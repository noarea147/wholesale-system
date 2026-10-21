import type { CustomerWithRelations } from "./customer.repository.js";

export interface CustomerDto {
  id: string;
  user: { id: string; email: string; fullName: string; phone: string | null };
  status: CustomerWithRelations["status"];
  priceList: { id: string; name: string; status: "ACTIVE" | "ARCHIVED" } | null;
  /** True when this customer currently gets negotiated prices. */
  isWholesale: boolean;
  createdAt: string;
}

export function toCustomerDto(customer: CustomerWithRelations): CustomerDto {
  return {
    id: customer.id,
    user: customer.user,
    status: customer.status,
    priceList: customer.priceList,
    isWholesale: customer.status === "ACTIVE" && customer.priceList?.status === "ACTIVE",
    createdAt: customer.createdAt.toISOString(),
  };
}
