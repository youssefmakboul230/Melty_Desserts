-- "How many do you have": set a size's stock to a number (0 = out of stock) in one step.
create function public.set_stock(p_variant uuid, p_quantity int)
returns void language plpgsql security definer set search_path = '' as $$
declare cur int;
begin
  if not (public.is_trusted_context() or public.has_permission('inventory.manage')) then
    raise exception 'not allowed to adjust stock' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 100000 then raise exception 'invalid quantity' using errcode = '23514'; end if;
  select quantity into cur from public.inventory where variant_id = p_variant for update;   -- a sale cannot slip in between
  if not found then raise exception 'unknown variant'; end if;
  if cur <> p_quantity then
    perform public.adjust_stock(p_variant, p_quantity - cur, 'MANUAL_CORRECTION', 'تعديل الكمية من لوحة التحكم / Quantity set by staff');
  end if;
end $$;
revoke all on function public.set_stock(uuid, int) from public, anon;
grant execute on function public.set_stock(uuid, int) to authenticated, service_role;

-- A kind that has run out can no longer be chosen for a mix.
create or replace function public.compute_quote(p_items jsonb, p_zone uuid, p_code text default null, p_lat numeric default null, p_lng numeric default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r record; z record; dc record;
  v_lines jsonb := '[]'::jsonb;
  v_issues jsonb := '[]'::jsonb;
  v_sub numeric(10,2) := 0;
  v_fee numeric(10,2) := 0;
  v_disc numeric(10,2) := 0;
  v_unit numeric(10,2);
  v_pct numeric;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_applied text;
  v_zone jsonb := 'null'::jsonb;
  v_cfg jsonb;
  v_km numeric;
  v_slat numeric; v_slng numeric;
  v_choices_en text; v_choices_ar text; v_total_qty int;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'TOO_MANY_LINES' using errcode = 'P0001'; end if;

  for r in
    -- a mix box is told apart by the pieces chosen for it, so two different boxes of one size stay two lines
    select (e ->> 'variant_id')::uuid as vid,
           (select jsonb_agg(x order by x) from jsonb_array_elements_text(case when jsonb_typeof(e -> 'picks') = 'array' then e -> 'picks' else '[]'::jsonb end) x) as picks,
           sum((e ->> 'qty')::int)::int as qty
    from jsonb_array_elements(p_items) e group by 1, 2 order by 1, 2
  loop
    if r.qty < 1 or r.qty > 99 then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'QTY_LIMIT'));
      continue;
    end if;
    select v.id, v.product_id, v.sku, v.label_en, v.label_ar, v.price, v.sale_price, i.quantity, p.pieces, p.mix_shape_ids,
           (select name from public.product_translations t where t.product_id = p.id and t.locale = 'en') as name_en,
           (select name from public.product_translations t where t.product_id = p.id and t.locale = 'ar') as name_ar
      into z
      from public.product_variants v
      join public.products p on p.id = v.product_id and p.status = 'ACTIVE'
      join public.inventory i on i.variant_id = v.id
     where v.id = r.vid and v.is_active and v.price > 0;      -- price 0 = "not priced yet": it cannot be sold
    if not found then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'UNAVAILABLE'));
      continue;
    end if;
    v_choices_en := null; v_choices_ar := null;
    if cardinality(z.mix_shape_ids) > 0 then
      -- With a piece count: exactly that many. Without one: two or more different kinds, each named once.
      -- Either way every pick is a product on sale in an allowed shape.
      if r.picks is null
         or (z.pieces is not null and jsonb_array_length(r.picks) <> z.pieces)
         or (z.pieces is null and (jsonb_array_length(r.picks) < 2
              or jsonb_array_length(r.picks) <> (select count(distinct x) from jsonb_array_elements_text(r.picks) x)))
         or exists (
           select 1 from jsonb_array_elements_text(r.picks) x where not exists (
             select 1 from public.products c where c.id = x::uuid and c.status = 'ACTIVE' and c.shape_id = any (z.mix_shape_ids) and cardinality(c.mix_shape_ids) = 0
               and exists (select 1 from public.product_variants cv join public.inventory ci on ci.variant_id = cv.id
                            where cv.product_id = c.id and cv.is_active and ci.quantity > 0))) then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'BOX_INCOMPLETE'));
        continue;
      end if;
      select string_agg(coalesce(t.en, t.ar) || case when z.pieces is null then '' else ' ×' || t.n end, ', ' order by t.en),
             string_agg(coalesce(t.ar, t.en) || case when z.pieces is null then '' else ' ×' || t.n end, '، ' order by t.en)
        into v_choices_en, v_choices_ar
        from (select count(*) as n,
                (select name from public.product_translations where product_id = x::uuid and locale = 'en') as en,
                (select name from public.product_translations where product_id = x::uuid and locale = 'ar') as ar
              from jsonb_array_elements_text(r.picks) x group by x) t;
    end if;
    -- the customer pays the best of: list price, the size's own sale price, or the best active offer (offers do not stack)
    v_pct := public.offer_percent(z.product_id);
    v_unit := least(case when z.sale_price is not null and z.sale_price < z.price then z.sale_price else z.price end,
                    case when v_pct > 0 then round(z.price * (100 - v_pct) / 100, 2) else z.price end);
    -- several boxes of the same size draw on one stock figure
    select sum((e ->> 'qty')::int)::int into v_total_qty from jsonb_array_elements(p_items) e where (e ->> 'variant_id')::uuid = r.vid;
    if z.quantity < v_total_qty then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('variant_id', r.vid, 'code', 'INSUFFICIENT_STOCK', 'available', z.quantity));
    end if;
    v_sub := v_sub + v_unit * r.qty;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', z.id, 'product_id', z.product_id, 'sku', z.sku,
      'name_en', coalesce(z.name_en, z.name_ar, z.sku), 'name_ar', coalesce(z.name_ar, z.name_en, z.sku),
      'label_en', z.label_en, 'label_ar', z.label_ar, 'choices_en', v_choices_en, 'choices_ar', v_choices_ar, 'picks', r.picks, 'unit_price', v_unit, 'qty', r.qty, 'line_total', v_unit * r.qty));
  end loop;

  select value into v_cfg from public.business_settings where key = 'delivery_pricing';
  if coalesce(v_cfg ->> 'mode', 'ZONE') = 'DISTANCE' then
    -- Price by straight-line distance from the shop to the customer's pin: base + per_km * km (rounded to whole EGP).
    v_slat := nullif(v_cfg ->> 'shop_lat', '')::numeric;
    v_slng := nullif(v_cfg ->> 'shop_lng', '')::numeric;
    if v_slat is null or v_slng is null then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'DELIVERY_NOT_CONFIGURED'));
    elsif p_lat is null or p_lng is null then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'LOCATION_REQUIRED'));
    elsif p_lat not between -90 and 90 or p_lng not between -180 and 180 then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'LOCATION_INVALID'));
    else
      v_km := round((6371 * 2 * asin(least(1, sqrt(
                power(sin(radians(p_lat - v_slat) / 2), 2) + cos(radians(v_slat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - v_slng) / 2), 2)
              ))))::numeric, 2);
      if nullif(v_cfg ->> 'max_km', '') is not null and v_km > (v_cfg ->> 'max_km')::numeric then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'OUT_OF_RANGE', 'max_km', (v_cfg ->> 'max_km')::numeric, 'distance_km', v_km));
      else
        v_fee := greatest(coalesce(nullif(v_cfg ->> 'min_fee', '')::numeric, 0),
                          round(coalesce(nullif(v_cfg ->> 'base_fee', '')::numeric, 0) + coalesce(nullif(v_cfg ->> 'per_km', '')::numeric, 0) * v_km));
        if nullif(v_cfg ->> 'free_from', '') is not null and v_sub >= (v_cfg ->> 'free_from')::numeric then v_fee := 0; end if;
        v_zone := jsonb_build_object('id', null, 'name_en', 'By distance (' || v_km || ' km)', 'name_ar', 'حسب المسافة (' || v_km || ' كم)',
          'fee', v_fee, 'free_delivery_threshold', nullif(v_cfg ->> 'free_from', '')::numeric, 'distance_km', v_km);
      end if;
    end if;
  elsif p_zone is null then
    v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'ZONE_REQUIRED'));
  else
    select * into z from public.delivery_zones where id = p_zone and is_active;
    if not found then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'ZONE_INVALID'));
    else
      v_fee := case when z.free_delivery_threshold is not null and v_sub >= z.free_delivery_threshold then 0 else z.fee end;
      v_zone := jsonb_build_object('id', z.id, 'name_en', z.name_en, 'name_ar', z.name_ar, 'fee', z.fee,
        'free_delivery_threshold', z.free_delivery_threshold, 'est_minutes_min', z.est_minutes_min, 'est_minutes_max', z.est_minutes_max);
    end if;
  end if;

  if v_code <> '' then
    select * into dc from public.discount_codes where code = v_code;
    if not found or not dc.is_active
       or (dc.starts_at is not null and dc.starts_at > now()) or (dc.ends_at is not null and dc.ends_at <= now())
       or (dc.max_uses is not null and dc.uses >= dc.max_uses) then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'CODE_INVALID'));
    elsif v_sub < dc.min_subtotal then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('code', 'CODE_MIN_SUBTOTAL', 'min_subtotal', dc.min_subtotal));
    else
      v_disc := case dc.kind when 'PERCENT' then round(v_sub * dc.value / 100, 2) else dc.value end;
      if dc.max_discount is not null then v_disc := least(v_disc, dc.max_discount); end if;
      v_disc := least(v_disc, v_sub);                 -- a discount can never push the order below zero
      v_applied := dc.code;
    end if;
  end if;

  return jsonb_build_object('lines', v_lines, 'issues', v_issues, 'subtotal', v_sub, 'delivery_fee', v_fee,
    'discount', v_disc, 'total', v_sub + v_fee - v_disc, 'zone', v_zone, 'code', v_applied);
end $$;
