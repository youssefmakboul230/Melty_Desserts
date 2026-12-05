-- Milestone 3: storefront support.
-- 1) Public availability check that never exposes exact stock or hidden products.
-- 2) Default (editable) website content for the homepage/about/footer. Real text is edited from the admin in Milestone 7.

create function public.variant_stock_status(p_variant_ids uuid[])
returns table (variant_id uuid, in_stock boolean, low_stock boolean, max_qty int)
language sql stable security definer set search_path = '' as $$
  select v.id,
         i.quantity > 0,
         i.quantity > 0 and i.quantity <= i.low_stock_threshold,
         least(i.quantity, 20)                      -- never reveals more than 20 units
  from public.product_variants v
  join public.products p on p.id = v.product_id and p.status = 'ACTIVE'
  join public.inventory i on i.variant_id = v.id
  where v.id = any (p_variant_ids) and v.is_active
    and cardinality(p_variant_ids) <= 100            -- bounded work per call
$$;
revoke all on function public.variant_stock_status(uuid[]) from public, anon, authenticated;
grant execute on function public.variant_stock_status(uuid[]) to anon, authenticated, service_role;

insert into public.website_content (key, content, is_active, display_order) values
 ('home.hero', '{
    "en": {"eyebrow": "Premium chocolate & desserts", "title": "Chocolate made to melt hearts", "subtitle": "Beautifully crafted chocolates and gift boxes for every moment worth sweetening.", "cta": "Shop the collection"},
    "ar": {"eyebrow": "شوكولاتة وحلويات فاخرة", "title": "شوكولاتة تذوب فيها القلوب", "subtitle": "شوكولاتة وبوكسات هدايا متقنة الصنع لكل لحظة تستحق أن تُحلّى.", "cta": "تسوّق المجموعة"}
  }', true, 10),
 ('home.brand_intro', '{
    "en": {"title": "Welcome to Melty Desserts", "body": "Melty Desserts is a chocolate and dessert brand built around one idea: every bite should feel like a small celebration. From molded and filled chocolates to gift boxes, each piece is designed to look as good as it tastes."},
    "ar": {"title": "أهلاً بك في ميلتي ديزرتس", "body": "ميلتي ديزرتس علامة للشوكولاتة والحلويات قائمة على فكرة واحدة: كل قضمة لازم تكون احتفال صغير. من الشوكولاتة المصبوبة والمحشوة إلى بوكسات الهدايا، كل قطعة مصممة لتبدو رائعة كما مذاقها."}
  }', true, 20),
 ('home.why_choose_us', '{
    "en": {"title": "Why choose Melty Desserts", "items": [
      {"title": "Made to impress", "body": "Elegant presentation that makes every box a gift."},
      {"title": "Variety for every taste", "body": "Molded, filled, nut-covered and assorted collections."},
      {"title": "Easy ordering", "body": "Order on the website or on WhatsApp, and follow your order every step."},
      {"title": "Pay your way", "body": "Cash on delivery or InstaPay."}]},
    "ar": {"title": "لماذا ميلتي ديزرتس", "items": [
      {"title": "تقديم يبهر", "body": "تغليف أنيق يجعل كل بوكس هدية."},
      {"title": "تنوع لكل الأذواق", "body": "شوكولاتة مصبوبة ومحشوة ومكسرات مغطاة وتشكيلات متنوعة."},
      {"title": "طلب سهل", "body": "اطلب من الموقع أو واتساب وتابع طلبك خطوة بخطوة."},
      {"title": "ادفع كما تحب", "body": "الدفع عند الاستلام أو إنستاباي."}]}
  }', true, 30),
 ('home.offers_banner', '{
    "en": {"title": "Special offers", "body": "", "cta": "See offers"},
    "ar": {"title": "عروض خاصة", "body": "", "cta": "شاهد العروض"}
  }', false, 40),
 ('home.testimonials', '{"items": []}', false, 50),
 ('site.about', '{
    "en": {"title": "About Melty Desserts", "body": "Melty Desserts is a premium chocolate and dessert brand. We create molded and filled chocolates, chocolate-covered nuts, gift boxes and seasonal collections, presented with care so every order feels special."},
    "ar": {"title": "عن ميلتي ديزرتس", "body": "ميلتي ديزرتس علامة فاخرة للشوكولاتة والحلويات. نصنع شوكولاتة مصبوبة ومحشوة ومكسرات مغطاة بالشوكولاتة وبوكسات هدايا ومجموعات موسمية، ونقدمها بعناية لتبدو كل طلبية مميزة."}
  }', true, 60),
 ('site.footer', '{
    "en": {"about": "Premium chocolates and desserts, made to melt."},
    "ar": {"about": "شوكولاتة وحلويات فاخرة تذوب في فمك."}
  }', true, 70)
on conflict (key) do nothing;
