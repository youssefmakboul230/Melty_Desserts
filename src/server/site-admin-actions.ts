"use server";
import { z } from "zod";
import { staffDb } from "@/server/admin-data";
import { errKey, field, finish, guard, readLocale, slugify, randomCode, textOf, uuidSchema } from "@/server/admin-guard";

const LANGS = ["en", "ar"] as const;
const text = (f: FormData, key: string, max: number) => textOf(max).parse(field(f, key).slice(0, max));
const BANNER_LINKS = ["/offers", "/shop", "/best-sellers", "/new"] as const;

/** Saves one website_content row, keeping any other fields it already had. */
async function saveContent(userId: string, key: string, content: Record<string, unknown>, active = true) {
  const db = await staffDb();
  const { data: old } = await db.from("website_content").select("content").eq("key", key).maybeSingle();
  const prev = (old?.content ?? {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...prev, ...content };
  for (const l of LANGS) if (content[l]) merged[l] = { ...(prev[l] as object), ...(content[l] as object) };
  return db.from("website_content").upsert({ key, content: merged, is_active: active, updated_by: userId }, { onConflict: "key" }).select("key");
}

export async function saveContentAction(f: FormData) {
  const loc = readLocale(f);
  const section = z.enum(["hero", "banner", "about", "footer", "slider"]).safeParse(field(f, "section"));
  if (!section.success) finish("content", loc, "err", "invalid");
  await guard("content.manage", loc, "content", async (u) => {
    const per = (build: (l: "en" | "ar") => object) => ({ en: build("en"), ar: build("ar") });
    let res;
    if (section.data === "hero") {
      res = await saveContent(u.id, "home.hero", per((l) => ({ title: text(f, `${l}_title`, 120), subtitle: text(f, `${l}_subtitle`, 300), cta: text(f, `${l}_cta`, 40) })));
    } else if (section.data === "banner") {
      const href = z.enum(BANNER_LINKS).catch("/offers").parse(field(f, "href"));
      const body = per((l) => ({ title: text(f, `${l}_title`, 120), body: text(f, `${l}_body`, 300), cta: text(f, `${l}_cta`, 40), href }));
      if (f.get("active") === "on" && (!body.en || !field(f, "en_title").trim() || !field(f, "ar_title").trim())) finish("content", loc, "err", "invalid");
      res = await saveContent(u.id, "home.offers_banner", body, f.get("active") === "on");
    } else if (section.data === "about") {
      res = await saveContent(u.id, "site.about", per((l) => ({ title: text(f, `${l}_title`, 120), body: text(f, `${l}_body`, 4000) })));
    } else if (section.data === "footer") {
      res = await saveContent(u.id, "site.footer", per((l) => ({ about: text(f, `${l}_about`, 200) })));
    } else {
      const ids = f.getAll("product").map(String).filter((x) => uuidSchema.safeParse(x).success).slice(0, 12);
      const mode = field(f, "mode") === "manual" ? "manual" : "featured";
      const seconds = Math.min(10, Math.max(3, Math.round(Number(field(f, "seconds")) || 4)));
      if (mode === "manual" && !ids.length) finish("content", loc, "err", "invalid");
      res = await saveContent(u.id, "home.hero_slider", { mode, product_ids: ids, interval_seconds: seconds });
    }
    const k = errKey(res.error); if (k) finish("content", loc, "err", k);
    if (!res.data?.length) finish("content", loc, "err", "forbidden");
  });
  finish("content", loc, "ok", "saved");
}

// ------------------------------------------------------------------ store information
const url = z.string().trim().max(200).refine((v) => v === "" || /^https:\/\/\S+$/i.test(v));
const phone = z.string().trim().max(20).regex(/^[+\d\s()-]*$/);

export async function saveStoreAction(f: FormData) {
  const loc = readLocale(f);
  const path = "settings/store";
  const part = z.enum(["availability", "contact", "policies"]).safeParse(field(f, "part"));
  if (!part.success) finish(path, loc, "err", "invalid");
  let key: string;
  let value: Record<string, unknown>;
  if (part.data === "availability") {
    key = "store_availability";
    value = { open: f.get("open") === "on", message_en: text(f, "message_en", 200), message_ar: text(f, "message_ar", 200) };
  } else if (part.data === "contact") {
    key = "contact";
    const p = z.object({ whatsapp_number: phone, phone, email: z.union([z.literal(""), z.email().max(120)]), instagram: url, facebook: url })
      .safeParse({ whatsapp_number: field(f, "whatsapp_number"), phone: field(f, "phone"), email: field(f, "email").trim(), instagram: field(f, "instagram"), facebook: field(f, "facebook") });
    if (!p.success) finish(path, loc, "err", "invalid");
    value = { ...p.data, address_en: text(f, "address_en", 300), address_ar: text(f, "address_ar", 300) };
  } else {
    key = "policies";
    value = { returns_en: text(f, "returns_en", 5000), returns_ar: text(f, "returns_ar", 5000), privacy_en: text(f, "privacy_en", 5000), privacy_ar: text(f, "privacy_ar", 5000) };
  }
  await guard("settings.manage", loc, path, async (u) => {
    const { data, error } = await (await staffDb()).from("business_settings").update({ value, updated_by: u.id }).eq("key", key).select("key");
    const k = errKey(error); if (k) finish(path, loc, "err", k);
    if (!data?.length) finish(path, loc, "err", "forbidden");
  });
  finish(path, loc, "ok", "saved");
}

// ------------------------------------------------------------------ categories
export async function saveCategoryAction(f: FormData) {
  const loc = readLocale(f);
  const path = "catalog/categories";
  const id = field(f, "id");
  const en = text(f, "name_en", 120);
  const ar = text(f, "name_ar", 120);
  const order = Math.round(Number(field(f, "order") || "0"));
  if (!en || !ar || !Number.isFinite(order) || order < 0 || order > 9999 || (id && !uuidSchema.safeParse(id).success)) finish(path, loc, "err", "invalid");
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    const row = { display_order: order, is_active: f.get("active") === "on" };
    const res = id
      ? await db.from("categories").update(row).eq("id", id).select("id")
      : await db.from("categories").insert({ ...row, slug: slugify(en) || `category-${randomCode(6).toLowerCase()}` }).select("id");
    const k = errKey(res.error); if (k) finish(path, loc, "err", k);
    const saved = res.data?.[0]?.id as string | undefined;
    if (!saved) finish(path, loc, "err", "forbidden");
    const tr = await db.from("category_translations").upsert([{ category_id: saved, locale: "en", name: en }, { category_id: saved, locale: "ar", name: ar }], { onConflict: "category_id,locale" });
    const k2 = errKey(tr.error); if (k2) finish(path, loc, "err", k2);
  });
  finish(path, loc, "ok", id ? "saved" : "created");
}

export async function deleteCategoryAction(f: FormData) {
  const loc = readLocale(f);
  const path = "catalog/categories";
  const id = uuidSchema.safeParse(field(f, "id"));
  if (!id.success) finish(path, loc, "err", "invalid");
  await guard("catalog.manage", loc, path, async () => {
    const db = await staffDb();
    const { count } = await db.from("product_categories").select("product_id", { count: "exact", head: true }).eq("category_id", id.data);
    if (count) finish(path, loc, "err", "inuse");
    const { data, error } = await db.from("categories").delete().eq("id", id.data).select("id");
    const k = errKey(error); if (k) finish(path, loc, "err", k);
    if (!data?.length) finish(path, loc, "err", "forbidden");
  });
  finish(path, loc, "ok", "deleted");
}
