import { describe, expect, it } from "vitest";
import { freeDeliveryProgress } from "@/lib/store/free-delivery";

describe("free delivery progress", () => {
  it("counts down to the amount and is reached exactly at it", () => {
    expect(freeDeliveryProgress(420, 1000)).toEqual({ reached: false, remaining: 580, percent: 42 });
    expect(freeDeliveryProgress(999.99, 1000)).toEqual({ reached: false, remaining: 0.01, percent: 99 });
    expect(freeDeliveryProgress(1000, 1000)).toEqual({ reached: true, remaining: 0, percent: 100 });
    expect(freeDeliveryProgress(1350.5, 1000).reached).toBe(true);
  });
});
