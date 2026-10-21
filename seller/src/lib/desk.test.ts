import assert from "node:assert/strict";
import { test } from "node:test";
import { amendedLines, canGrow, minutesLeft, nextStep, TAB_STATUSES, telLink } from "./desk.ts";

test("one step forward, by status and fulfilment", () => {
  assert.equal(nextStep({ status: "PENDING", fulfilment: { type: "DELIVERY" } }), "confirm");
  assert.equal(nextStep({ status: "CONFIRMED", fulfilment: { type: "DELIVERY" } }), "dispatch");
  assert.equal(nextStep({ status: "CONFIRMED", fulfilment: { type: "PICKUP" } }), "markReady");
  assert.equal(nextStep({ status: "OUT_FOR_DELIVERY", fulfilment: { type: "DELIVERY" } }), "complete");
  assert.equal(nextStep({ status: "READY_FOR_PICKUP", fulfilment: { type: "PICKUP" } }), "complete");
  assert.equal(nextStep({ status: "COMPLETED", fulfilment: { type: "PICKUP" } }), null);
  assert.equal(nextStep({ status: "CANCELLED", fulfilment: { type: "DELIVERY" } }), null);
});

test("every status belongs to exactly one tab", () => {
  const all = Object.values(TAB_STATUSES).flat();
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual([...all].sort(), ["CANCELLED", "COMPLETED", "CONFIRMED", "OUT_FOR_DELIVERY", "PENDING", "READY_FOR_PICKUP"]);
});

test("confirmation countdown", () => {
  const now = Date.parse("2026-10-19T10:00:00Z");
  assert.equal(minutesLeft("2026-10-19T10:04:10Z", now), 5);
  assert.equal(minutesLeft("2026-10-19T09:59:00Z", now), -1);
  assert.equal(minutesLeft(null, now), null);
});

test("phone numbers as typed become dialable links", () => {
  assert.equal(telLink("+216 20 123 456"), "tel:+21620123456");
  assert.equal(telLink("(71) 000-001"), "tel:71000001");
});

test("amending: only changed lines are sent; prepared orders only shrink; never empty", () => {
  const lines = [{ variantId: "a", quantity: 3 }, { variantId: "b", quantity: 1 }];
  assert.deepEqual(amendedLines("CONFIRMED", lines, { a: 2 }), [{ variantId: "a", quantity: 2 }]);
  assert.deepEqual(amendedLines("PENDING", lines, { b: 4 }), [{ variantId: "b", quantity: 4 }]);
  assert.equal(amendedLines("OUT_FOR_DELIVERY", lines, { b: 2 }), null);
  assert.deepEqual(amendedLines("OUT_FOR_DELIVERY", lines, { b: 0 }), [{ variantId: "b", quantity: 0 }]);
  assert.equal(amendedLines("PENDING", lines, { a: 0, b: 0 }), null);
  assert.equal(amendedLines("PENDING", lines, { a: -1 }), null);
  assert.deepEqual(amendedLines("PENDING", lines, {}), []);
  assert.equal(canGrow("READY_FOR_PICKUP"), false);
});
