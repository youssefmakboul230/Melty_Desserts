// Usage: node scripts/merge-messages.mjs <patch.json>   patch = { en: {...}, ar: {...} } merged into messages/<locale>.json "Admin" namespace
import fs from "node:fs";
const patch = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const merge = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === "object" && !Array.isArray(v) ? merge(a[k] && typeof a[k] === "object" ? a[k] : {}, v) : v; return a; };
for (const l of ["en", "ar"]) {
  const p = `messages/${l}.json`;
  const j = JSON.parse(fs.readFileSync(p, "utf8"));
  merge(j.Admin, patch[l]);
  fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
}
