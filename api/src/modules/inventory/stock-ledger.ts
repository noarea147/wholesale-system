import type { StockMovementType } from "@prisma/client";
import { BusinessRuleError } from "../../lib/errors.js";
import type { Balance, InventoryRepository } from "./inventory.repository.js";

export interface LedgerContext {
  businessId: string;
  actorUserId: string | null;
}

export interface MovementMeta {
  reason?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
}

export interface StockLine {
  variantId: string;
  quantity: number;
}

/**
 * The only way stock changes. Each operation updates the balance and writes the matching
 * ledger row, through a repository bound to the caller's transaction, so a balance never
 * changes without its explanation (and vice versa).
 *
 * Multi-line operations process lines in variantId order: concurrent transactions touch rows
 * in the same order and cannot deadlock each other.
 *
 * Phase 4 (orders) reuses `reserve`, `release` and `consumeReserved` inside its own transaction.
 */
export class StockLedger {
  constructor(
    private readonly inventory: InventoryRepository,
    private readonly ctx: LedgerContext,
  ) {}

  async receive(locationId: string, lines: StockLine[], meta: MovementMeta = {}): Promise<void> {
    for (const line of sortLines(lines)) {
      const after = await this.inventory.addOnHand(this.ctx.businessId, locationId, line.variantId, line.quantity);
      await this.record(locationId, line.variantId, "RECEIPT", line.quantity, 0, after, meta);
    }
  }

  /** Removes available stock, e.g. when a transfer leaves. Fails the whole operation if any line is short. */
  async takeOut(locationId: string, lines: StockLine[], type: StockMovementType, meta: MovementMeta = {}): Promise<void> {
    for (const line of sortLines(lines)) {
      const after = await this.inventory.takeAvailable(this.ctx.businessId, locationId, line.variantId, line.quantity);
      if (!after) throw await this.insufficient(locationId, line);
      await this.record(locationId, line.variantId, type, -line.quantity, 0, after, meta);
    }
  }

  /** Adds stock that comes from elsewhere in the business (transfer arrival or return). */
  async putIn(locationId: string, lines: StockLine[], type: StockMovementType, meta: MovementMeta = {}): Promise<void> {
    for (const line of sortLines(lines)) {
      const after = await this.inventory.addOnHand(this.ctx.businessId, locationId, line.variantId, line.quantity);
      await this.record(locationId, line.variantId, type, line.quantity, 0, after, meta);
    }
  }

  /** Stock count: sets on-hand to what was physically counted. Cannot go below what orders already hold. */
  async adjustTo(locationId: string, counts: { variantId: string; countedQuantity: number }[], meta: MovementMeta): Promise<void> {
    const sorted = [...counts].sort((a, b) => a.variantId.localeCompare(b.variantId));
    for (const { variantId, countedQuantity } of sorted) {
      const before = await this.inventory.lockLevel(this.ctx.businessId, locationId, variantId);
      if (countedQuantity < before.reserved) {
        throw new BusinessRuleError(
          "Counted quantity is below the quantity reserved for open orders",
          "BELOW_RESERVED",
          { variantId, countedQuantity, reserved: before.reserved },
        );
      }
      const delta = countedQuantity - before.onHand;
      if (delta === 0) continue;
      const after = await this.inventory.setOnHand(this.ctx.businessId, locationId, variantId, countedQuantity);
      await this.record(locationId, variantId, "ADJUSTMENT", delta, 0, after, meta);
    }
  }

  async reserve(locationId: string, lines: StockLine[], meta: MovementMeta = {}): Promise<void> {
    for (const line of sortLines(lines)) {
      const after = await this.inventory.reserve(this.ctx.businessId, locationId, line.variantId, line.quantity);
      if (!after) throw await this.insufficient(locationId, line);
      await this.record(locationId, line.variantId, "RESERVATION", 0, line.quantity, after, meta);
    }
  }

  async release(locationId: string, lines: StockLine[], meta: MovementMeta = {}): Promise<void> {
    for (const line of sortLines(lines)) {
      const after = await this.inventory.release(this.ctx.businessId, locationId, line.variantId, line.quantity);
      if (!after) throw this.reservationMismatch(line);
      await this.record(locationId, line.variantId, "RELEASE", 0, -line.quantity, after, meta);
    }
  }

  async consumeReserved(locationId: string, lines: StockLine[], meta: MovementMeta = {}): Promise<void> {
    for (const line of sortLines(lines)) {
      const after = await this.inventory.consumeReserved(this.ctx.businessId, locationId, line.variantId, line.quantity);
      if (!after) throw this.reservationMismatch(line);
      await this.record(locationId, line.variantId, "SALE", -line.quantity, -line.quantity, after, meta);
    }
  }

  private record(
    locationId: string,
    variantId: string,
    type: StockMovementType,
    onHandDelta: number,
    reservedDelta: number,
    after: Balance,
    meta: MovementMeta,
  ): Promise<void> {
    return this.inventory.recordMovement({
      businessId: this.ctx.businessId,
      locationId,
      variantId,
      type,
      onHandDelta,
      reservedDelta,
      after,
      reason: meta.reason ?? null,
      referenceType: meta.referenceType ?? null,
      referenceId: meta.referenceId ?? null,
      actorUserId: this.ctx.actorUserId,
    });
  }

  private async insufficient(locationId: string, line: StockLine): Promise<BusinessRuleError> {
    const balance = await this.inventory.lockLevel(this.ctx.businessId, locationId, line.variantId);
    return new BusinessRuleError("Not enough stock available", "INSUFFICIENT_STOCK", {
      locationId,
      variantId: line.variantId,
      requested: line.quantity,
      available: balance.onHand - balance.reserved,
    });
  }

  /** Releasing more than was reserved is a bug in the caller, not a user error. */
  private reservationMismatch(line: StockLine): Error {
    return new Error(`Reservation mismatch for variant ${line.variantId}: cannot release/consume ${line.quantity}`);
  }
}

function sortLines(lines: StockLine[]): StockLine[] {
  return [...lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
}
