// Concatenates supabase/migrations/*.sql (in order) into supabase/all_migrations.sql for pasting into the SQL Editor.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const dir = "supabase/migrations";
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const out = files.map((f) => `-- ===== ${f} =====\n${readFileSync(`${dir}/${f}`, "utf8")}`).join("\n");
writeFileSync("supabase/all_migrations.sql", out);
console.log(`Combined ${files.length} migrations (${out.split("\n").length} lines).`);
