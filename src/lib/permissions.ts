/**
 * Single source of truth for permission keys in application code.
 * A test (tests/db/structure.test.ts) fails if this list drifts from the `permissions` table seeded by the migrations.
 */
export const PERMISSIONS = [
  "orders.view", "orders.create", "orders.update_status", "orders.cancel", "orders.export", "orders.adjust_price",
  "payments.view", "payments.verify", "payments.refund_record",
  "catalog.view", "catalog.manage",
  "inventory.view", "inventory.manage",
  "customers.view", "customers.manage",
  "analytics.view", "loyalty.view", "loyalty.manage",
  "delivery.manage",
  "whatsapp.view", "whatsapp.reply", "whatsapp.manage",
  "notifications.manage",
  "storage.view", "storage.delete", "storage.cleanup", "storage.configure",
  "database.cleanup",
  "reports.view", "reports.export",
  "content.manage",
  "settings.view", "settings.manage", "settings.manage_sensitive",
  "staff.manage", "audit.view",
  "finance.view", "finance.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export const isPermission = (v: string): v is Permission => (PERMISSIONS as readonly string[]).includes(v);
