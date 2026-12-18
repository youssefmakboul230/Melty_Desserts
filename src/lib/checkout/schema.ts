import { z } from "zod";
import { normalizePhone } from "./phone";

const phone = z.string().trim().min(1).transform((v, ctx) => {
  const n = normalizePhone(v);
  if (!n) { ctx.addIssue({ code: "custom", message: "invalid_phone" }); return z.NEVER; }
  return n;
});
const optionalPhone = z.string().trim().optional().transform((v, ctx) => {
  if (!v) return undefined;
  const n = normalizePhone(v);
  if (!n) { ctx.addIssue({ code: "custom", message: "invalid_phone" }); return z.NEVER; }
  return n;
});
const text = (min: number, max: number) => z.string().trim().min(min).max(max);

/** Everything the customer may send. Prices are NOT part of this: the database prices the order. */
export const checkoutSchema = z.object({
  name: text(2, 160),
  phone,
  whatsapp: optionalPhone,
  zoneId: z.uuid().optional(),                 // required in zone mode (the database enforces it); unused in distance mode
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  addressLine: text(5, 300),
  addressDetails: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(500).optional(),
  paymentMethod: z.enum(["COD", "INSTAPAY"]),
  code: z.string().trim().max(32).regex(/^[A-Za-z0-9_-]*$/).optional(),
  items: z.array(z.object({ variantId: z.uuid(), qty: z.number().int().min(1).max(99), picks: z.array(z.uuid()).max(100).optional() })).min(1).max(50),
  locale: z.enum(["en", "ar"]),
  idempotencyKey: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/),
  redeemPoints: z.number().int().min(0).max(10_000_000).optional(),        // loyalty: needs loyaltyRef
  loyaltyRef: z.object({ number: z.string().max(20), token: z.string().max(128) }).optional(),
  tracking: z.object({ consent: z.boolean(), sourceUrl: z.string().max(300).optional() }).optional(),   // consent claim only: no price or total is ever taken from here
  website: z.string().max(0).optional(),     // honeypot: real people leave it empty
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;
