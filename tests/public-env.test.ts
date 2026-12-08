/** `.env.production` is committed so browser code gets its settings at build time. It must stay public-only and current. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const entries = readFileSync(".env.production", "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]);
const vars = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, "")).vars as Record<string, string>;

describe(".env.production", () => {
  it("holds only public values, never a secret", () => {
    for (const [k, v] of entries) {
      expect(k).toMatch(/^NEXT_PUBLIC_/);
      expect(v).not.toMatch(/sb_secret_|service_role|^eyJ/);
    }
  });
  it("gives the browser the same Supabase project the Worker uses", () => {
    expect(Object.fromEntries(entries)).toEqual(vars);
  });
});
