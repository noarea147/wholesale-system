import { describe, expect, it } from "vitest";
import { distanceMeters } from "../src/lib/geo.js";
import { formatMoney } from "../src/lib/money.js";
import { planTransition } from "../src/modules/orders/order-state.js";

const pickup = (status: Parameters<typeof planTransition>[0]["status"]) => ({ status, fulfilmentType: "PICKUP" as const });
const delivery = (status: Parameters<typeof planTransition>[0]["status"]) => ({ status, fulfilmentType: "DELIVERY" as const });

describe("order state machine", () => {
  it("walks a pickup order through its lifecycle", () => {
    expect(planTransition(pickup("PENDING"), "CONFIRM", "STAFF")).toEqual({ to: "CONFIRMED", stock: null, markPaid: false });
    expect(planTransition(pickup("CONFIRMED"), "MARK_READY", "STAFF").to).toBe("READY_FOR_PICKUP");
    expect(planTransition(pickup("READY_FOR_PICKUP"), "COMPLETE", "STAFF")).toEqual({
      to: "COMPLETED",
      stock: "CONSUME",
      markPaid: true,
    });
  });

  it("walks a delivery order through its lifecycle", () => {
    expect(planTransition(delivery("CONFIRMED"), "DISPATCH", "STAFF").to).toBe("OUT_FOR_DELIVERY");
    expect(planTransition(delivery("OUT_FOR_DELIVERY"), "COMPLETE", "STAFF").stock).toBe("CONSUME");
  });

  it("does not mix pickup and delivery steps", () => {
    expect(() => planTransition(pickup("CONFIRMED"), "DISPATCH", "STAFF")).toThrow(/Cannot dispatch/);
    expect(() => planTransition(delivery("CONFIRMED"), "MARK_READY", "STAFF")).toThrow(/Cannot mark ready/);
  });

  it("cannot skip steps or leave a final state", () => {
    expect(() => planTransition(pickup("PENDING"), "COMPLETE", "STAFF")).toThrow();
    expect(() => planTransition(pickup("COMPLETED"), "CANCEL", "STAFF")).toThrow();
    expect(() => planTransition(pickup("CANCELLED"), "CONFIRM", "STAFF")).toThrow();
  });

  it("customers can only cancel, and only while pending", () => {
    expect(planTransition(pickup("PENDING"), "CANCEL", "CUSTOMER")).toEqual({ to: "CANCELLED", stock: "RELEASE", markPaid: false });
    expect(() => planTransition(pickup("CONFIRMED"), "CANCEL", "CUSTOMER")).toThrow();
    expect(() => planTransition(pickup("PENDING"), "CONFIRM", "CUSTOMER")).toThrow();
  });

  it("staff can cancel until handover, releasing stock", () => {
    expect(planTransition(delivery("OUT_FOR_DELIVERY"), "CANCEL", "STAFF").stock).toBe("RELEASE");
  });

  it("explains refusals with a machine-readable code", () => {
    try {
      planTransition(pickup("CANCELLED"), "CONFIRM", "STAFF");
    } catch (error) {
      expect(error).toMatchObject({ code: "INVALID_TRANSITION", details: { status: "CANCELLED", action: "CONFIRM" } });
    }
  });
});

describe("helpers", () => {
  it("computes distances (Tunis → Sousse ≈ 115 km)", () => {
    const km = distanceMeters({ latitude: 36.8065, longitude: 10.1815 }, { latitude: 35.8256, longitude: 10.6084 }) / 1000;
    expect(km).toBeGreaterThan(110);
    expect(km).toBeLessThan(120);
  });

  it("formats money by the currency's decimals", () => {
    expect(formatMoney(45_000, "TND")).toBe("45.000 TND");
    expect(formatMoney(1999, "EUR")).toBe("19.99 EUR");
  });
});
