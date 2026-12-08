/** What the order function's refusal means. Shared by the website checkout and staff order entry. */
export type PlaceError = "issues" | "closed" | "loyalty" | "rate_limit" | "invalid" | "server";

export function placeError(message: string): PlaceError {
  if (message.includes("ORDER_ISSUES")) return "issues";
  if (message.includes("STORE_CLOSED")) return "closed";
  if (message.includes("LOYALTY_CHANGED")) return "loyalty";
  if (message.includes("RATE_LIMIT")) return "rate_limit";
  if (/INVALID_DETAILS|INVALID_PAYMENT_METHOD|EMPTY_CART|TOO_MANY_LINES/.test(message)) return "invalid";
  return "server";
}
