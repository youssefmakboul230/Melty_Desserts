// Backup of the live data to this computer, run by the owner: `npm run backup` (needs SUPABASE_SECRET_KEY in .env.local).
// Supabase Free has no automatic backups. The result holds customer data and payment screenshots:
// keep it private (the backups/ folder is ignored by git). It only reads; it changes nothing.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set in .env.local"); process.exit(1); }
const db = createClient(url, key, { auth: { persistSession: false } });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
const out = path.join(process.env.BACKUP_DIR || "backups", stamp);
await mkdir(path.join(out, "tables"), { recursive: true });
const problems = [];

const spec = await (await fetch(`${url}/rest/v1/`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })).json();
const tables = Object.keys(spec.definitions ?? {}).sort();
if (!tables.length) { console.error("Could not read the list of tables. Check the secret key."); process.exit(1); }
let rows = 0;
for (const table of tables) {
  const order = Object.keys(spec.definitions[table].properties ?? {}).slice(0, 2);   // a stable order for paging
  const all = [];
  for (let from = 0; ; from += 1000) {
    let query = db.from(table).select("*");
    for (const column of order) query = query.order(column);
    const { data, error } = await query.range(from, from + 999);
    if (error) { problems.push(`${table}: ${error.message}`); break; }
    all.push(...data);
    if (data.length < 1000) break;
  }
  await writeFile(path.join(out, "tables", `${table}.json`), JSON.stringify(all, null, 1));
  rows += all.length;
}

const users = [];
for (let page = 1; ; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) { problems.push(`accounts: ${error.message}`); break; }
  users.push(...data.users.map((u) => ({ id: u.id, email: u.email, created_at: u.created_at })));
  if (data.users.length < 1000) break;
}
await writeFile(path.join(out, "accounts.json"), JSON.stringify(users, null, 1));

let files = 0, bytes = 0;
async function copy(bucket, folder = "") {
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(bucket).list(folder, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
    if (error) { problems.push(`${bucket}/${folder}: ${error.message}`); return; }
    for (const entry of data) {
      const name = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.id === null) { await copy(bucket, name); continue; }       // a folder
      const target = path.join(out, "files", bucket, ...name.split("/"));
      if (!path.resolve(target).startsWith(path.resolve(out) + path.sep)) { problems.push(`skipped unsafe name ${bucket}/${name}`); continue; }
      const file = await db.storage.from(bucket).download(name);
      if (file.error) { problems.push(`${bucket}/${name}: ${file.error.message}`); continue; }
      await mkdir(path.dirname(target), { recursive: true });
      const buffer = Buffer.from(await file.data.arrayBuffer());
      await writeFile(target, buffer);
      files++; bytes += buffer.length;
    }
    if (data.length < 1000) return;
  }
}
for (const bucket of ["product-images", "brand-assets", "payment-proofs", "customer-uploads"]) await copy(bucket);

await writeFile(path.join(out, "summary.json"), JSON.stringify({ taken_at: new Date().toISOString(), tables: tables.length, rows, accounts: users.length, files, bytes, problems }, null, 2));
console.log(`Saved to ${out}: ${tables.length} tables (${rows} rows), ${users.length} accounts, ${files} files (${(bytes / 1048576).toFixed(1)} MB).`);
if (problems.length) { console.error(`${problems.length} problem(s):\n- ${problems.slice(0, 10).join("\n- ")}`); process.exitCode = 1; }
