/** Back-off before the next try after attempt number `attempt` (1-based) failed: 1 min, 5, 15, 60, then 4 hours. After 5 tries the message is given up on. */
export const MAX_ATTEMPTS = 5;
const MINUTES = [1, 5, 15, 60, 240];
export function backoffMinutes(attempt: number): number { return MINUTES[Math.min(Math.max(attempt, 1), MINUTES.length) - 1]; }
/** The WhatsApp customer-service window: free text is only allowed within 24 hours of the customer's last message. */
export function windowOpen(lastInboundAt: string | null, now: number): boolean {
  if (!lastInboundAt) return false;
  const t = Date.parse(lastInboundAt);
  return Number.isFinite(t) && now - t < 24 * 3600 * 1000;
}
