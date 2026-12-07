import { z } from "zod";

/** Loyalty rules as stored in business_settings 'loyalty'. The database enforces them; this validates what the admin types. */
export const loyaltySchema = z.object({
  enabled: z.boolean(),
  earn_points_per_egp: z.number().min(0).max(1000),
  points_per_redemption_unit: z.number().int().min(1).max(1_000_000),
  egp_per_redemption_unit: z.number().min(0.01).max(100_000),
  min_redeem_points: z.number().int().min(0).max(10_000_000),
  max_redeem_percent_of_order: z.number().min(1).max(90),      // never 100%: an order always has something left to pay
});
export type LoyaltyRules = z.infer<typeof loyaltySchema>;

export const DEFAULT_RULES: LoyaltyRules = { enabled: false, earn_points_per_egp: 1, points_per_redemption_unit: 1000, egp_per_redemption_unit: 10, min_redeem_points: 1000, max_redeem_percent_of_order: 50 };

export const rulesFrom = (value: unknown): LoyaltyRules => {
  const p = loyaltySchema.safeParse({ ...DEFAULT_RULES, ...(value && typeof value === "object" ? value : {}) });
  return p.success ? p.data : DEFAULT_RULES;
};
