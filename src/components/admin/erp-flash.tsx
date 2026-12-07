import { getTranslations } from "next-intl/server";
import { Flash } from "./flash";

const OK = ["created", "saved", "deleted", "sizes", "sizeAdded", "sizeDeleted", "photoDeleted", "primary", "stock", "threshold", "note", "sent", "botOn", "botOff", "handled", "retried", "points"];
const ERR = ["invalid", "forbidden", "duplicate", "inuse", "stock", "reason", "failed", "nosize", "hasorders", "sale", "lastsize", "sizeused", "photo", "window", "notconfigured", "sendfailed", "points", "password", "self"];

/** Result banner for the ERP pages. Only known keys from the URL are looked up. */
export async function ErpFlash({ ok, err }: { ok?: string; err?: string }) {
  const t = await getTranslations("Admin.flash");
  return <Flash ok={ok} err={err} okText={ok && OK.includes(ok) ? t(`ok.${ok}`) : null} errText={err ? t(`err.${ERR.includes(err) ? err : "failed"}`) : null} />;
}
