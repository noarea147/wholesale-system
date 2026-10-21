import type { CustomerAddress } from "@prisma/client";
import { BusinessRuleError, NotFoundError } from "../../lib/errors.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AddressRepository } from "./address.repository.js";
import type { CreateAddressInput, UpdateAddressInput } from "./address.schemas.js";

const MAX_ADDRESSES = 20;

export function toAddressDto(address: CustomerAddress) {
  return {
    id: address.id,
    label: address.label,
    address: address.address,
    city: address.city,
    coordinates: { latitude: address.latitude, longitude: address.longitude },
    isDefault: address.isDefault,
  };
}

/** A signed-in customer's address book: every query is keyed by their own user ID. */
export class AddressService {
  constructor(
    private readonly addresses: AddressRepository,
    private readonly transaction: TransactionRunner<{ addresses: AddressRepository }>,
  ) {}

  async list(userId: string) {
    return (await this.addresses.list(userId)).map(toAddressDto);
  }

  async create(userId: string, input: CreateAddressInput) {
    return this.transaction(async ({ addresses }) => {
      const count = await addresses.count(userId);
      if (count >= MAX_ADDRESSES) throw new BusinessRuleError(`At most ${MAX_ADDRESSES} saved addresses`, "TOO_MANY_ADDRESSES");
      const isDefault = input.isDefault ?? count === 0; // the first one is the default
      if (isDefault) await addresses.clearDefault(userId);
      return toAddressDto(await addresses.create({ ...input, userId, isDefault }));
    });
  }

  async update(userId: string, id: string, input: UpdateAddressInput) {
    return this.transaction(async ({ addresses }) => {
      if (!(await addresses.find(userId, id))) throw new NotFoundError("Address");
      if (input.isDefault) await addresses.clearDefault(userId);
      return toAddressDto(await addresses.update(id, input));
    });
  }

  async delete(userId: string, id: string): Promise<void> {
    if (!(await this.addresses.delete(userId, id))) throw new NotFoundError("Address");
  }
}
