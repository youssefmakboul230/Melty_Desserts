import "server-only";
import { rulesFrom } from "@/lib/loyalty";
import { staffDb } from "@/server/admin-data";

export type LoyaltyTx = { id: string; type: string; points: number; balanceAfter: number; note: string | null; createdAt: string; customerId: string; customer: string };
type TxRow = { id: string; type: string; points: number; balance_after: number; note: string | null; created_at: string; customer_id: string; customers: { full_name: string } | null };
const TX = "id, type, points, balance_after, note, created_at, customer_id, customers(full_name)";
const toTx = (r: TxRow): LoyaltyTx => ({ id: r.id, type: r.type, points: r.points, balanceAfter: r.balance_after, note: r.note, createdAt: r.created_at, customerId: r.customer_id, customer: r.customers?.full_name ?? "" });

export async function getLoyaltyOverview(q: string) {
  const db = await staffDb();
  const term = q.replace(/[^\p{L}\p{N}+ ]/gu, "").trim().slice(0, 60);
  let members = db.from("loyalty_accounts").select("customer_id, balance, updated_at, customers!inner(full_name, phone)").order("balance", { ascending: false }).limit(50);
  if (term) members = members.or(`full_name.ilike.%${term}%,phone.ilike.%${term.replace(/^0/, "")}%`, { referencedTable: "customers" });
  const [rules, list, all, tx] = await Promise.all([
    db.from("business_settings").select("value").eq("key", "loyalty").maybeSingle(),
    members,
    db.from("loyalty_accounts").select("balance").gt("balance", 0).limit(10000),
    db.from("loyalty_transactions").select(TX).order("created_at", { ascending: false }).limit(30),
  ]);
  const balances = (all.data ?? []) as { balance: number }[];
  return {
    rules: rulesFrom(rules.data?.value),
    members: ((list.data ?? []) as unknown as { customer_id: string; balance: number; customers: { full_name: string; phone: string } }[]).map((m) => ({ id: m.customer_id, balance: m.balance, name: m.customers.full_name, phone: m.customers.phone })),
    holders: balances.length,
    outstanding: balances.reduce((n, b) => n + b.balance, 0),
    recent: ((tx.data ?? []) as unknown as TxRow[]).map(toTx),
  };
}

export async function getCustomerLoyalty(customerId: string) {
  const db = await staffDb();
  const [acc, tx] = await Promise.all([
    db.from("loyalty_accounts").select("balance").eq("customer_id", customerId).maybeSingle(),
    db.from("loyalty_transactions").select(TX).eq("customer_id", customerId).order("created_at", { ascending: false }).limit(50),
  ]);
  return { balance: Number(acc.data?.balance ?? 0), history: ((tx.data ?? []) as unknown as TxRow[]).map(toTx) };
}
