import type { LevelWithLocation, LevelWithVariant, MovementWithNames } from "./inventory.repository.js";
import type { TransferWithDetails } from "./transfer.repository.js";

export interface StockQuantities {
  onHand: number;
  reserved: number;
  available: number;
}

function quantities(level: { onHand: number; reserved: number }): StockQuantities {
  return { onHand: level.onHand, reserved: level.reserved, available: level.onHand - level.reserved };
}

export function toLocationStockDto(level: LevelWithVariant) {
  return {
    variant: { id: level.variant.id, sku: level.variant.sku, name: level.variant.name },
    product: level.variant.product,
    ...quantities(level),
    updatedAt: level.updatedAt.toISOString(),
  };
}

export function toVariantStockDto(variantId: string, levels: LevelWithLocation[]) {
  const total = levels.reduce(
    (sum, level) => ({ onHand: sum.onHand + level.onHand, reserved: sum.reserved + level.reserved }),
    { onHand: 0, reserved: 0 },
  );
  return {
    variantId,
    total: quantities(total),
    locations: levels.map((level) => ({ location: level.location, ...quantities(level) })),
  };
}

export function toMovementDto(movement: MovementWithNames) {
  return {
    id: movement.id,
    locationId: movement.locationId,
    variantId: movement.variantId,
    variant: { id: movement.variant.id, sku: movement.variant.sku, name: movement.variant.name, productName: movement.variant.product.name },
    location: movement.location,
    type: movement.type,
    onHandDelta: movement.onHandDelta,
    reservedDelta: movement.reservedDelta,
    onHandAfter: movement.onHandAfter,
    reservedAfter: movement.reservedAfter,
    reason: movement.reason,
    reference: movement.referenceType ? { type: movement.referenceType, id: movement.referenceId } : null,
    actorUserId: movement.actorUserId,
    createdAt: movement.createdAt.toISOString(),
  };
}

export function toTransferDto(transfer: TransferWithDetails) {
  return {
    id: transfer.id,
    status: transfer.status,
    from: transfer.fromLocation,
    to: transfer.toLocation,
    note: transfer.note,
    lines: transfer.lines.map((line) => ({ variant: line.variant, quantity: line.quantity })),
    createdById: transfer.createdById,
    closedById: transfer.closedById,
    createdAt: transfer.createdAt.toISOString(),
    closedAt: transfer.closedAt?.toISOString() ?? null,
  };
}
