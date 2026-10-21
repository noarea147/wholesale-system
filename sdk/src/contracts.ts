// GENERATED from platform/api/src/contracts.ts — do not edit.
// Regenerate with `npm run contracts` in platform/api (the API test suite fails while this file is stale).

/** An amount in minor units (millimes for TND, cents for EUR) with its ISO currency. */
export type Money = {
  amount: number;
  currency: string;
};

export type PageQuery = {
  cursor?: string;
  limit?: number;
};

export type PageMeta = {
  nextCursor: null | string;
};

/** Error body of every non-2xx JSON response. */
export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
};

export type User = {
  id: string;
  email: string;
  fullName: string;
  phone: null | string;
  platformRole: "USER" | "ADMIN";
  emailVerified: boolean;
  locale: "fr" | "en" | "ar";
  createdAt: string;
};

/** Register/login answer. `refreshToken` is only present for mobile clients (web gets an httpOnly cookie). */
export type AuthSession = {
  user: User;
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken?: string;
};

export type RefreshedSession = {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken?: string;
};

export type RegisterInput = {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
};

export type LoginInput = {
  email: string;
  password: string;
};

export type ChangePasswordInput = {
  currentPassword: string;
  newPassword: string;
};

export type ResetPasswordInput = {
  token: string;
  password: string;
};

export type ChangeEmailInput = {
  newEmail: string;
  password: string;
};

export type UpdateProfileInput = {
  fullName?: string;
  phone?: null | string;
  locale?: "fr" | "en" | "ar";
};

export type Notification = {
  id: string;
  type: "ORDER_ASSIGNED" | "ORDER_REROUTED" | "ORDER_ESCALATED" | "ORDER_STATUS_CHANGED" | "ORDER_AMENDED" | "LOW_STOCK" | "TRADE_APPLICATION_RECEIVED" | "TRADE_APPLICATION_DECIDED";
  title: string;
  body: string;
  data: {
    orderId?: string;
    businessId?: string;
    locationId?: string;
    applicationId?: string;
    variantId?: string;
    status?: string;
  };
  read: boolean;
  createdAt: string;
};

export type NotificationsQuery = {
  limit?: number;
  cursor?: string;
  unreadOnly?: boolean;
};

export type PushDeviceInput = {
  token: string;
  platform: "ios" | "android";
};

export type ShopInfo = {
  name: string;
  slug: string;
  currency: string;
  checkout: {
    deliveryEnabled: boolean;
    pickupEnabled: boolean;
    deliveryFee: Money;
    freeDeliveryThreshold: null | Money;
  };
};

export type ShopCategory = {
  id: string;
  name: string;
  slug: string;
  parentId: null | string;
  position: number;
};

export type PickupLocation = {
  id: string;
  name: string;
  address: string;
  city: string;
  phone: null | string;
  coordinates: {
    latitude: number;
    longitude: number;
  };
};

export type PublicProduct = {
  id: string;
  name: string;
  slug: string;
  description: string;
  categoryId: null | string;
  images: {
    url: string;
    thumbnailUrl: string;
    alt: string;
    width: null | number;
    height: null | number;
  }[];
  variants: {
    id: string;
    sku: string;
    name: string;
    options: {
      [key: string]: string;
    };
    price: Money;
    compareAtPrice: null | Money;
    tiers: {
      minQuantity: number;
      unitPrice: Money;
    }[];
    inStock: boolean;
    minOrderQuantity: number;
    fitmentNote?: string;
  }[];
};

export type PricingMode = "RETAIL" | "WHOLESALE";

export type ShopProductsQuery = {
  limit?: number;
  cursor?: string;
  make?: string;
  model?: string;
  engine?: string;
  year?: number;
  category?: string;
  q?: string;
};

export type QuoteInput = {
  lines: {
    variantId: string;
    quantity: number;
  }[];
  fulfilment: {
    type: "DELIVERY";
    address: string;
    city: string;
    latitude: number;
    longitude: number;
  } | {
    type: "PICKUP";
    locationId: string;
  };
  promoCode?: string;
  referralCode?: string;
};

export type Quote = {
  pricing: "RETAIL" | "WHOLESALE";
  lines: {
    unitPrice: Money;
    retailUnitPrice: Money;
    lineTotal: Money;
    variantId: string;
    sku: string;
    productName: string;
    variantName: string;
    quantity: number;
    vatRateBps: number;
  }[];
  subtotal: Money;
  discount: Money;
  promoCode: null | string;
  referralCode: null | string;
  deliveryFee: Money;
  total: Money;
  fulfilment: {
    type: "DELIVERY" | "PICKUP";
    location: {
      name: string;
      address: string;
      city: string;
    };
  };
};

export type CheckoutInput = {
  lines: {
    variantId: string;
    quantity: number;
  }[];
  fulfilment: {
    type: "DELIVERY";
    address: string;
    city: string;
    latitude: number;
    longitude: number;
  } | {
    type: "PICKUP";
    locationId: string;
  };
  contact: {
    name: string;
    phone: string;
    email?: string;
  };
  promoCode?: string;
  referralCode?: string;
  note?: string;
  expectedTotal?: number;
};

/** `accessToken` lets a guest open the order later (store it with the order link). */
export type PlacedOrder = {
  accessToken: string;
  order: CustomerOrder;
};

export type CustomerOrder = {
  history: {
    status: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
    at: string;
  }[];
  id: string;
  number: number;
  shop: {
    id: string;
    name: string;
    slug: string;
  };
  status: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
  fulfilment: {
    type: "DELIVERY" | "PICKUP";
    location: {
      name: string;
      address: string;
      city: string;
      phone: null | string;
    };
    deliveryAddress: null | {
      address: null | string;
      city: null | string;
    };
  };
  payment: {
    method: "CASH_ON_DELIVERY" | "PAY_AT_PICKUP";
    status: "UNPAID" | "PAID";
  };
  pricing: "RETAIL" | "WHOLESALE";
  lines: {
    variantId: string;
    sku: string;
    productName: string;
    variantName: string;
    quantity: number;
    unitPrice: Money;
    retailUnitPrice: Money;
    lineTotal: Money;
  }[];
  subtotal: Money;
  discount: Money;
  deliveryFee: Money;
  total: Money;
  contact: {
    name: string;
    phone: string;
    email: null | string;
  };
  note: string;
  cancelReason: null | string;
  amendments: {
    at: string;
    reason: string;
    totalBefore: Money;
    totalAfter: Money;
    changes: {
      variantId: string;
      sku: string;
      productName: string;
      variantName: string;
      from: number;
      to: number;
    }[];
  }[];
  creditNotes: {
    id: string;
    number: string;
    issuedAt: string;
    total: Money;
  }[];
  createdAt: string;
};

export type TradeApplicationInput = {
  companyName: string;
  phone: string;
  taxId?: string;
  message?: string;
};

export type MyTradeApplication = {
  id: string;
  shop: {
    name: string;
    slug: string;
  };
  applicant: {
    id: string;
    email: string;
    fullName: string;
  };
  companyName: string;
  taxId: null | string;
  phone: string;
  message: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  decisionNote: null | string;
  decidedAt: null | string;
  createdAt: string;
};

export type MyReferral = {
  id: string;
  code: string;
  status: "ACTIVE" | "DISABLED";
  commissionBps: number;
  locationId: null | string;
  partner: {
    id: string;
    email: string;
    fullName: string;
  };
  shop: {
    name: string;
    slug: string;
  };
  shareUrl: string;
  earned: Money;
  paid: Money;
  balance: Money;
  createdAt: string;
};

export type CommissionEntry = {
  id: string;
  type: "EARNED" | "PAYOUT" | "REVERSAL";
  amount: Money;
  orderId: null | string;
  note: null | string;
  at: string;
};

export type InvitationPreview = {
  businessName: string;
  role: "STAFF" | "OWNER" | "MANAGER";
  email: string;
};

export type AcceptedInvitation = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
  dispatch: {
    timezone: string;
    orderConfirmationMinutes: number;
  };
  invoicing: {
    legalName: null | string;
    taxId: null | string;
    legalAddress: null | string;
    vatRateBps: number;
    locale: "fr" | "en";
  };
  checkout: {
    deliveryEnabled: boolean;
    pickupEnabled: boolean;
    deliveryFee: Money;
    freeDeliveryThreshold: null | Money;
  };
  myRole?: "STAFF" | "OWNER" | "MANAGER";
  supportAccess?: boolean;
};

export type MyBusiness = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
  dispatch: {
    timezone: string;
    orderConfirmationMinutes: number;
  };
  invoicing: {
    legalName: null | string;
    taxId: null | string;
    legalAddress: null | string;
    vatRateBps: number;
    locale: "fr" | "en";
  };
  checkout: {
    deliveryEnabled: boolean;
    pickupEnabled: boolean;
    deliveryFee: Money;
    freeDeliveryThreshold: null | Money;
  };
  myRole?: "STAFF" | "OWNER" | "MANAGER";
  supportAccess?: boolean;
};

export type Business = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
  dispatch: {
    timezone: string;
    orderConfirmationMinutes: number;
  };
  invoicing: {
    legalName: null | string;
    taxId: null | string;
    legalAddress: null | string;
    vatRateBps: number;
    locale: "fr" | "en";
  };
  checkout: {
    deliveryEnabled: boolean;
    pickupEnabled: boolean;
    deliveryFee: Money;
    freeDeliveryThreshold: null | Money;
  };
  myRole?: "STAFF" | "OWNER" | "MANAGER";
  supportAccess?: boolean;
};

export type CreateBusinessInput = {
  name: string;
  currency: string;
  timezone?: string;
};

export type UpdateBusinessInput = {
  name?: string;
  deliveryEnabled?: boolean;
  pickupEnabled?: boolean;
  deliveryFee?: number;
  freeDeliveryThreshold?: null | number;
  timezone?: string;
  orderConfirmationMinutes?: number;
  legalName?: null | string;
  taxId?: null | string;
  legalAddress?: null | string;
  vatRateBps?: number;
  locale?: "fr" | "en";
};

export type Member = {
  userId: string;
  email: string;
  fullName: string;
  role: "STAFF" | "OWNER" | "MANAGER";
  joinedAt: string;
};

export type MemberRole = "STAFF" | "OWNER" | "MANAGER";

export type Invitation = {
  id: string;
  email: string;
  role: "STAFF" | "OWNER" | "MANAGER";
  expiresAt: string;
  createdAt: string;
};

export type InviteInput = {
  email: string;
  role: MemberRole;
};

export type Category = {
  id: string;
  name: string;
  slug: string;
  parentId: null | string;
  position: number;
};

export type CreateCategoryInput = {
  name: string;
  slug?: string;
  parentId?: null | string;
  position?: number;
};

export type UpdateCategoryInput = {
  name?: string;
  slug?: string;
  parentId?: null | string;
  position?: number;
};

export type Product = {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: "ACTIVE" | "DRAFT" | "ARCHIVED";
  categoryId: null | string;
  vatRateBps: null | number;
  variants: {
    id: string;
    sku: string;
    name: string;
    options: {
      [key: string]: string;
    };
    price: Money;
    compareAtPrice: null | Money;
    status: "ACTIVE" | "ARCHIVED";
    position: number;
    minOrderQuantity: number;
    reorderLevel: null | number;
  }[];
  images: {
    url: string;
    thumbnailUrl: string;
    alt: string;
    width: null | number;
    height: null | number;
    uploadId: string;
  }[];
  createdAt: string;
  updatedAt: string;
};

export type ProductsQuery = {
  limit?: number;
  cursor?: string;
  status?: "ACTIVE" | "DRAFT" | "ARCHIVED";
  categoryId?: string;
  q?: string;
};

export type CreateProductInput = {
  name: string;
  slug?: string;
  description?: string;
  categoryId?: null | string;
  vatRateBps?: null | number;
  variants?: CreateVariantInput[];
};

export type UpdateProductInput = {
  name?: string;
  slug?: string;
  description?: string;
  categoryId?: null | string;
  vatRateBps?: null | number;
  status?: "ACTIVE" | "DRAFT" | "ARCHIVED";
};

export type CreateVariantInput = {
  sku: string;
  name: string;
  price: number;
  options?: {
    [key: string]: string;
  };
  compareAtPrice?: null | number;
  position?: number;
  minOrderQuantity?: number;
  reorderLevel?: null | number;
};

export type UpdateVariantInput = {
  sku?: string;
  name?: string;
  options?: {
    [key: string]: string;
  };
  price?: number;
  compareAtPrice?: null | number;
  position?: number;
  minOrderQuantity?: number;
  reorderLevel?: null | number;
  status?: "ACTIVE" | "ARCHIVED";
};

export type ProductImagesInput = {
  uploadId: string;
  alt?: string;
}[];

export type CatalogImportResult = {
  dryRun: boolean;
  products: {
    created: number;
    updated: number;
  };
  variants: {
    created: number;
    updated: number;
  };
};

export type CatalogImportQuery = {
  dryRun?: boolean;
};

export type FitmentImportResult = {
  dryRun: boolean;
  rows: number;
  vehicles: number;
  replaced: number;
};

export type VehicleOptions = {
  makes: string[];
  models: string[];
  engines: string[];
};

export type VehiclesQuery = {
  make?: string;
  model?: string;
};

export type UploadRequestInput = {
  purpose: "PRODUCT_IMAGE";
  contentType: string;
};

export type UploadTicket = {
  upload: UploadedImage;
  instructions: {
    method: "POST";
    url: string;
    fields: {
      [key: string]: string;
    };
    fileField: string;
  } | {
    method: "PUT";
    url: string;
    headers: {
      [key: string]: string;
    };
  };
};

export type UploadedImage = {
  id: string;
  status: "PENDING" | "REJECTED" | "READY" | "EXPIRED" | "DELETED";
  contentType: string;
  maxBytes: number;
  bytes: null | number;
  width: null | number;
  height: null | number;
  url: null | string;
  thumbnailUrl: null | string;
  expiresAt: string;
};

export type PriceList = {
  id: string;
  name: string;
  status: "ACTIVE" | "ARCHIVED";
  minOrderAmount: null | number;
  createdAt: string;
};

export type PriceListDetails = {
  id: string;
  name: string;
  status: "ACTIVE" | "ARCHIVED";
  minOrderAmount: null | number;
  createdAt: string;
  entries: {
    variantId: string;
    sku: string;
    variantName: string;
    retailPrice: Money;
    tiers: {
      minQuantity: number;
      unitPrice: Money;
    }[];
  }[];
};

export type CreatePriceListInput = {
  name: string;
  minOrderAmount?: null | number;
};

export type UpdatePriceListInput = {
  name?: string;
  status?: "ACTIVE" | "ARCHIVED";
  minOrderAmount?: null | number;
};

export type PriceTiersInput = {
  minQuantity: number;
  unitPrice: number;
}[];

export type PriceTiersResult = {
  id: string;
  name: string;
  status: "ACTIVE" | "ARCHIVED";
  minOrderAmount: null | number;
  createdAt: string;
  entries: {
    variantId: string;
    sku: string;
    variantName: string;
    retailPrice: Money;
    tiers: {
      minQuantity: number;
      unitPrice: Money;
    }[];
  }[];
};

export type Customer = {
  id: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    phone: null | string;
  };
  status: "ACTIVE" | "BLOCKED";
  priceList: null | {
    id: string;
    name: string;
    status: "ACTIVE" | "ARCHIVED";
  };
  isWholesale: boolean;
  createdAt: string;
};

export type CustomersQuery = {
  limit?: number;
  cursor?: string;
  priceListId?: string;
};

export type AddCustomerInput = {
  email: string;
  priceListId?: null | string;
};

export type UpdateCustomerInput = {
  priceListId?: null | string;
  status?: "ACTIVE" | "BLOCKED";
};

export type Location = {
  id: string;
  type: "WAREHOUSE" | "POINT_OF_SALE";
  name: string;
  code: string;
  phone: null | string;
  address: {
    line: string;
    city: string;
    country: string;
  };
  coordinates: null | {
    latitude: number;
    longitude: number;
  };
  sellsOnline: boolean;
  deliveryRadiusKm: null | number;
  openingHours: null | {
    sun?: [string, string][];
    mon?: [string, string][];
    tue?: [string, string][];
    wed?: [string, string][];
    thu?: [string, string][];
    fri?: [string, string][];
    sat?: [string, string][];
  };
  status: "ACTIVE" | "INACTIVE";
};

export type LocationDetails = {
  id: string;
  type: "WAREHOUSE" | "POINT_OF_SALE";
  name: string;
  code: string;
  phone: null | string;
  address: {
    line: string;
    city: string;
    country: string;
  };
  coordinates: null | {
    latitude: number;
    longitude: number;
  };
  sellsOnline: boolean;
  deliveryRadiusKm: null | number;
  openingHours: null | {
    sun?: [string, string][];
    mon?: [string, string][];
    tue?: [string, string][];
    wed?: [string, string][];
    thu?: [string, string][];
    fri?: [string, string][];
    sat?: [string, string][];
  };
  status: "ACTIVE" | "INACTIVE";
};

export type CreateLocationInput = {
  type: "WAREHOUSE" | "POINT_OF_SALE";
  name: string;
  code: string;
  addressLine: string;
  city: string;
  country: string;
  phone?: null | string;
  latitude?: null | number;
  longitude?: null | number;
  sellsOnline?: boolean;
  deliveryRadiusKm?: null | number;
  openingHours?: null | {
    sun?: [string, string][];
    mon?: [string, string][];
    tue?: [string, string][];
    wed?: [string, string][];
    thu?: [string, string][];
    fri?: [string, string][];
    sat?: [string, string][];
  };
};

export type UpdateLocationInput = {
  name?: string;
  code?: string;
  phone?: null | string;
  addressLine?: string;
  city?: string;
  country?: string;
  latitude?: null | number;
  longitude?: null | number;
  sellsOnline?: boolean;
  deliveryRadiusKm?: null | number;
  openingHours?: null | {
    sun?: [string, string][];
    mon?: [string, string][];
    tue?: [string, string][];
    wed?: [string, string][];
    thu?: [string, string][];
    fri?: [string, string][];
    sat?: [string, string][];
  };
  status?: "ACTIVE" | "INACTIVE";
};

export type LocationMember = {
  email: string;
  fullName: string;
  id: string;
};

export type StockLine = {
  updatedAt: string;
  onHand: number;
  reserved: number;
  available: number;
  variant: {
    id: string;
    sku: string;
    name: string;
  };
  product: {
    id: string;
    name: string;
  };
};

export type StockQuery = {
  limit?: number;
  cursor?: string;
  q?: string;
};

export type VariantStock = {
  variantId: string;
  total: {
    onHand: number;
    reserved: number;
    available: number;
  };
  locations: {
    onHand: number;
    reserved: number;
    available: number;
    location: {
      type: "WAREHOUSE" | "POINT_OF_SALE";
      code: string;
      id: string;
      name: string;
      status: "ACTIVE" | "INACTIVE";
    };
  }[];
};

export type ReceiveStockInput = {
  lines: {
    variantId: string;
    quantity: number;
  }[];
  reference?: string;
  note?: string;
};

export type AdjustStockInput = {
  reason: "STOCK_COUNT" | "DAMAGED" | "LOST" | "FOUND" | "OTHER";
  lines: {
    variantId: string;
    countedQuantity: number;
  }[];
  note?: string;
};

export type StockMovement = {
  id: string;
  locationId: string;
  variantId: string;
  variant: {
    id: string;
    sku: string;
    name: string;
    productName: string;
  };
  location: {
    id: string;
    name: string;
  };
  type: "RECEIPT" | "ADJUSTMENT" | "TRANSFER_OUT" | "TRANSFER_IN" | "TRANSFER_RETURN" | "RESERVATION" | "RELEASE" | "SALE" | "CUSTOMER_RETURN";
  onHandDelta: number;
  reservedDelta: number;
  onHandAfter: number;
  reservedAfter: number;
  reason: null | string;
  reference: null | {
    type: string;
    id: null | string;
  };
  actorUserId: null | string;
  createdAt: string;
};

export type StockMovementsQuery = {
  limit?: number;
  cursor?: string;
  locationId?: string;
  variantId?: string;
  type?: "RECEIPT" | "ADJUSTMENT" | "TRANSFER_OUT" | "TRANSFER_IN" | "TRANSFER_RETURN" | "RESERVATION" | "RELEASE" | "SALE" | "CUSTOMER_RETURN";
};

export type Transfer = {
  id: string;
  status: "CANCELLED" | "IN_TRANSIT" | "RECEIVED";
  from: {
    type: "WAREHOUSE" | "POINT_OF_SALE";
    code: string;
    id: string;
    name: string;
  };
  to: {
    type: "WAREHOUSE" | "POINT_OF_SALE";
    code: string;
    id: string;
    name: string;
  };
  note: string;
  lines: {
    variant: {
      id: string;
      name: string;
      sku: string;
    };
    quantity: number;
  }[];
  createdById: null | string;
  closedById: null | string;
  createdAt: string;
  closedAt: null | string;
};

export type TransferSummary = {
  id: string;
  status: "CANCELLED" | "IN_TRANSIT" | "RECEIVED";
  from: {
    type: "WAREHOUSE" | "POINT_OF_SALE";
    code: string;
    id: string;
    name: string;
  };
  to: {
    type: "WAREHOUSE" | "POINT_OF_SALE";
    code: string;
    id: string;
    name: string;
  };
  note: string;
  lines: {
    variant: {
      id: string;
      name: string;
      sku: string;
    };
    quantity: number;
  }[];
  createdById: null | string;
  closedById: null | string;
  createdAt: string;
  closedAt: null | string;
};

export type TransfersQuery = {
  limit?: number;
  cursor?: string;
  status?: "CANCELLED" | "IN_TRANSIT" | "RECEIVED";
};

export type CreateTransferInput = {
  fromLocationId: string;
  toLocationId: string;
  lines: {
    variantId: string;
    quantity: number;
  }[];
  note?: string;
};

export type StaffOrder = {
  locationId: string;
  customerUserId: null | string;
  dispatch: {
    confirmBy: null | string;
    rerouteCount: number;
    escalated: boolean;
  };
  deliveryCoordinates: null | {
    latitude: number;
    longitude: number;
  };
  history: {
    from: null | "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
    to: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
    actor: "CUSTOMER" | "STAFF" | "SYSTEM";
    actorUserId: null | string;
    note: null | string;
    at: string;
  }[];
  id: string;
  number: number;
  shop: {
    id: string;
    name: string;
    slug: string;
  };
  status: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
  fulfilment: {
    type: "DELIVERY" | "PICKUP";
    location: {
      name: string;
      address: string;
      city: string;
      phone: null | string;
    };
    deliveryAddress: null | {
      address: null | string;
      city: null | string;
    };
  };
  payment: {
    method: "CASH_ON_DELIVERY" | "PAY_AT_PICKUP";
    status: "UNPAID" | "PAID";
  };
  pricing: "RETAIL" | "WHOLESALE";
  lines: {
    variantId: string;
    sku: string;
    productName: string;
    variantName: string;
    quantity: number;
    unitPrice: Money;
    retailUnitPrice: Money;
    lineTotal: Money;
  }[];
  subtotal: Money;
  discount: Money;
  deliveryFee: Money;
  total: Money;
  contact: {
    name: string;
    phone: string;
    email: null | string;
  };
  note: string;
  cancelReason: null | string;
  amendments: {
    at: string;
    reason: string;
    totalBefore: Money;
    totalAfter: Money;
    changes: {
      variantId: string;
      sku: string;
      productName: string;
      variantName: string;
      from: number;
      to: number;
    }[];
  }[];
  creditNotes: {
    id: string;
    number: string;
    issuedAt: string;
    total: Money;
  }[];
  createdAt: string;
};

export type BusinessOrdersQuery = {
  limit?: number;
  cursor?: string;
  status?: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
  locationId?: string;
};

export type Promotion = {
  id: string;
  code: string;
  kind: "PERCENT" | "FIXED_AMOUNT";
  value: {
    percentBps: number;
    amount?: undefined;
  } | {
    amount: Money;
    percentBps?: undefined;
  };
  minSubtotal: null | Money;
  startsAt: null | string;
  endsAt: null | string;
  maxRedemptions: null | number;
  redemptions: number;
  oncePerCustomer: boolean;
  status: "ACTIVE" | "DISABLED";
};

export type CreatePromotionInput = {
  code: string;
  kind: "PERCENT" | "FIXED_AMOUNT";
  value: number;
  minSubtotal?: null | number;
  startsAt?: null | string;
  endsAt?: null | string;
  maxRedemptions?: null | number;
  oncePerCustomer?: boolean;
};

export type UpdatePromotionInput = {
  status?: "ACTIVE" | "DISABLED";
  endsAt?: null | string;
  maxRedemptions?: null | number;
};

export type Referral = {
  id: string;
  code: string;
  status: "ACTIVE" | "DISABLED";
  commissionBps: number;
  locationId: null | string;
  partner: {
    id: string;
    email: string;
    fullName: string;
  };
  shop: {
    name: string;
    slug: string;
  };
  shareUrl: string;
  earned: Money;
  paid: Money;
  balance: Money;
  createdAt: string;
};

export type CreateReferralInput = {
  partnerEmail: string;
  commissionBps: number;
  code?: string;
  locationId?: null | string;
};

export type UpdateReferralInput = {
  status?: "ACTIVE" | "DISABLED";
  commissionBps?: number;
  locationId?: null | string;
};

export type PayoutInput = {
  amount: number;
  note: string;
};

export type PayoutResult = {
  id: string;
  code: string;
  status: "ACTIVE" | "DISABLED";
  commissionBps: number;
  locationId: null | string;
  partner: {
    id: string;
    email: string;
    fullName: string;
  };
  shop: {
    name: string;
    slug: string;
  };
  shareUrl: string;
  earned: Money;
  paid: Money;
  balance: Money;
  createdAt: string;
};

export type TradeApplication = {
  id: string;
  shop: {
    name: string;
    slug: string;
  };
  applicant: {
    id: string;
    email: string;
    fullName: string;
  };
  companyName: string;
  taxId: null | string;
  phone: string;
  message: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  decisionNote: null | string;
  decidedAt: null | string;
  createdAt: string;
};

export type TradeApplicationsQuery = {
  limit?: number;
  cursor?: string;
  status?: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
};

export type ApproveApplicationInput = {
  priceListId: string;
  note?: string;
};

export type InvoiceSummary = {
  id: string;
  orderId: string;
  number: string;
  issuedAt: string;
  orderNumber: number;
  seller: {
    name: string;
    legalName?: null | string;
    taxId: null | string;
    address: null | string;
    phone?: null | string;
    email?: null | string;
  };
  buyer: {
    name: string;
    legalName?: null | string;
    taxId: null | string;
    address: null | string;
    phone?: null | string;
    email?: null | string;
  };
  lines: {
    unitPriceInclVat: Money;
    discount: Money;
    totalInclVat: Money;
    vat: Money;
    totalExclVat: Money;
    sku: string;
    description: string;
    quantity: number;
    vatRateBps: number;
  }[];
  vatSummary: {
    vatRateBps: number;
    totalExclVat: Money;
    vat: Money;
  }[];
  totalExclVat: Money;
  totalVat: Money;
  totalInclVat: Money;
};

export type Invoice = {
  id: string;
  orderId: string;
  number: string;
  issuedAt: string;
  orderNumber: number;
  seller: {
    name: string;
    legalName?: null | string;
    taxId: null | string;
    address: null | string;
    phone?: null | string;
    email?: null | string;
  };
  buyer: {
    name: string;
    legalName?: null | string;
    taxId: null | string;
    address: null | string;
    phone?: null | string;
    email?: null | string;
  };
  lines: {
    unitPriceInclVat: Money;
    discount: Money;
    totalInclVat: Money;
    vat: Money;
    totalExclVat: Money;
    sku: string;
    description: string;
    quantity: number;
    vatRateBps: number;
  }[];
  vatSummary: {
    vatRateBps: number;
    totalExclVat: Money;
    vat: Money;
  }[];
  totalExclVat: Money;
  totalVat: Money;
  totalInclVat: Money;
};

export type AuditEvent = {
  id: string;
  businessId: null | string;
  actorUserId: null | string;
  action: string;
  target: {
    type: string;
    id: null | string;
  };
  data: {
    [key: string]: unknown;
  };
  at: string;
};

export type CreditNote = {
  id: string;
  number: string;
  orderId: string;
  issuedAt: string;
  reason: string;
  restocked: boolean;
  lines: {
    sku: string;
    description: string;
    quantity: number;
    total: Money;
  }[];
  totalInclVat: Money;
  totalVat: Money;
};

export type SavedAddress = {
  id: string;
  label: string;
  address: string;
  city: string;
  coordinates: {
    latitude: number;
    longitude: number;
  };
  isDefault: boolean;
};

export type SaveAddressInput = {
  label: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  isDefault?: boolean;
};

export type UpdateAddressInput = {
  label?: string;
  address?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  isDefault?: boolean;
};

export type SalesReport = {
  period: {
    from: string;
    to: string;
    timezone: string;
  };
  totals: {
    orders: number;
    sales: Money;
    refunds: Money;
    refundCount: number;
    net: Money;
    discounts: Money;
    averageOrder: Money;
  };
  byDay: {
    day: string;
    orders: number;
    sales: Money;
    refunds: Money;
  }[];
  byLocation: {
    locationId: string;
    name: string;
    orders: number;
    sales: Money;
  }[];
  topProducts: {
    sku: string;
    description: string;
    quantity: number;
    sales: Money;
  }[];
  outcomes: {
    [key: string]: number;
  };
};

export type SalesQuery = {
  from?: string;
  to?: string;
  locationId?: string;
};

export type LowStockItem = {
  locationId: string;
  locationName: string;
  variantId: string;
  sku: string;
  variantName: string;
  productName: string;
  available: number;
  reorderLevel: number;
};

export type ReturnInput = {
  lines: {
    variantId: string;
    quantity: number;
  }[];
  reason: string;
  restock: boolean;
  refundDelivery?: boolean;
};

export type AmendOrderInput = {
  lines: {
    variantId: string;
    quantity: number;
  }[];
  reason: string;
};

export type ContactInput = {
  name: string;
  email: string;
  message: string;
  phone?: string;
  orderNumber?: number;
};

export type ShopListing = {
  name: string;
  slug: string;
};

export type ShopsQuery = {
  limit?: number;
  cursor?: string;
  q?: string;
};

export type PlatformStats = {
  activeUsers: number;
  activeBusinesses: number;
  suspendedBusinesses: number;
  last7Days: {
    newUsers: number;
    newBusinesses: number;
    failedEmails: number;
  };
  now: {
    escalatedOrders: number;
    waitingEmails: number;
  };
  last30Days: {
    ordersByStatus: {
      [key: string]: number;
    };
    completedRevenue: {
      orders: number;
      amount: number;
      currency: string;
    }[];
  };
};

export type AdminBusiness = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  status: "ACTIVE" | "SUSPENDED";
  members: number;
  orders: number;
  createdAt: string;
};

export type AdminUser = {
  id: string;
  email: string;
  fullName: string;
  platformRole: "USER" | "ADMIN";
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  emailVerified: boolean;
  businesses: number;
  createdAt: string;
};

export type AdminBusinessesQuery = {
  limit?: number;
  cursor?: string;
  q?: string;
  status?: "ACTIVE" | "SUSPENDED";
};

export type AdminUsersQuery = {
  limit?: number;
  cursor?: string;
  q?: string;
  status?: "ACTIVE" | "SUSPENDED" | "DELETED";
};

export type AdminAuditQuery = {
  limit?: number;
  cursor?: string;
  businessId?: string;
  actorUserId?: string;
  targetId?: string;
  action?: string;
};

export type AdminBusinessDetail = {
  legalName: null | string;
  taxId: null | string;
  timezone: string;
  members: {
    userId: string;
    fullName: string;
    email: string;
    role: "STAFF" | "OWNER" | "MANAGER";
    userStatus: "ACTIVE" | "SUSPENDED" | "DELETED";
  }[];
  locations: {
    type: "WAREHOUSE" | "POINT_OF_SALE";
    id: string;
    name: string;
    status: "ACTIVE" | "INACTIVE";
    city: string;
    sellsOnline: boolean;
  }[];
  counts: {
    products: number;
    activeProducts: number;
    orders: number;
    invoices: number;
    tradeCustomers: number;
  };
  ordersByStatus: {
    [key: string]: number;
  };
  last30Days: {
    completedOrders: number;
    completedRevenue: Money;
  };
  id: string;
  name: string;
  slug: string;
  currency: string;
  status: "ACTIVE" | "SUSPENDED";
  orders: number;
  createdAt: string;
};

export type AdminUserDetail = {
  phone: null | string;
  locale: string;
  memberships: {
    business: {
      id: string;
      name: string;
      status: "ACTIVE" | "SUSPENDED";
      slug: string;
    };
    role: "STAFF" | "OWNER" | "MANAGER";
    since: string;
  }[];
  orders: number;
  activeSessions: {
    signedInAt: string;
    expiresAt: string;
    device: null | string;
    ip: null | string;
  }[];
  id: string;
  email: string;
  fullName: string;
  platformRole: "USER" | "ADMIN";
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  emailVerified: boolean;
  businesses: number;
  createdAt: string;
};

export type AdminOrder = {
  id: string;
  number: number;
  business: {
    id: string;
    name: string;
  };
  status: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
  fulfilment: "DELIVERY" | "PICKUP";
  total: Money;
  customer: string;
  escalated: boolean;
  createdAt: string;
};

export type AdminOrdersQuery = {
  limit?: number;
  cursor?: string;
  q?: string;
  status?: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
  businessId?: string;
  escalated?: boolean;
};

export type AdminOrderDetail = {
  business: {
    id: string;
    name: string;
    slug: string;
  };
  locationId: string;
  customerUserId: null | string;
  dispatch: {
    confirmBy: null | string;
    rerouteCount: number;
    escalated: boolean;
  };
  deliveryCoordinates: null | {
    latitude: number;
    longitude: number;
  };
  history: {
    from: null | "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
    to: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
    actor: "CUSTOMER" | "STAFF" | "SYSTEM";
    actorUserId: null | string;
    note: null | string;
    at: string;
  }[];
  id: string;
  number: number;
  shop: {
    id: string;
    name: string;
    slug: string;
  };
  status: "PENDING" | "CONFIRMED" | "READY_FOR_PICKUP" | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
  fulfilment: {
    type: "DELIVERY" | "PICKUP";
    location: {
      name: string;
      address: string;
      city: string;
      phone: null | string;
    };
    deliveryAddress: null | {
      address: null | string;
      city: null | string;
    };
  };
  payment: {
    method: "CASH_ON_DELIVERY" | "PAY_AT_PICKUP";
    status: "UNPAID" | "PAID";
  };
  pricing: "RETAIL" | "WHOLESALE";
  lines: {
    variantId: string;
    sku: string;
    productName: string;
    variantName: string;
    quantity: number;
    unitPrice: Money;
    retailUnitPrice: Money;
    lineTotal: Money;
  }[];
  subtotal: Money;
  discount: Money;
  deliveryFee: Money;
  total: Money;
  contact: {
    name: string;
    phone: string;
    email: null | string;
  };
  note: string;
  cancelReason: null | string;
  amendments: {
    at: string;
    reason: string;
    totalBefore: Money;
    totalAfter: Money;
    changes: {
      variantId: string;
      sku: string;
      productName: string;
      variantName: string;
      from: number;
      to: number;
    }[];
  }[];
  creditNotes: {
    id: string;
    number: string;
    issuedAt: string;
    total: Money;
  }[];
  createdAt: string;
};

export type AdminEmail = {
  id: string;
  to: string;
  subject: string;
  status: "PENDING" | "SENT" | "FAILED";
  attempts: number;
  lastError: null | string;
  nextAttemptAt: null | string;
  sentAt: null | string;
  createdAt: string;
};

export type AdminEmailsQuery = {
  limit?: number;
  cursor?: string;
  q?: string;
  status?: "PENDING" | "SENT" | "FAILED";
};

export type AdminReasonInput = {
  reason: string;
};

export type PlatformRoleInput = {
  platformRole: "USER" | "ADMIN";
  reason: string;
};

export type BusinessStatusInput = {
  status: "ACTIVE" | "SUSPENDED";
  reason: string;
};

export type UserStatusInput = {
  status: "ACTIVE" | "SUSPENDED";
  reason: string;
};

export type Endpoints = {
  "POST /auth/register": {
    body: RegisterInput;
    data: AuthSession;
  };
  "POST /auth/login": {
    body: LoginInput;
    data: AuthSession;
  };
  "POST /auth/refresh": {
    body: {
      refreshToken?: string;
    };
    data: RefreshedSession;
  };
  "POST /auth/logout": {
    body: {
      refreshToken?: string;
    };
    empty: true;
  };
  "POST /auth/logout-all": {
    empty: true;
  };
  "POST /auth/email/verification": {
    data: {
      sent: true;
    };
  };
  "POST /auth/email/verify": {
    body: {
      token: string;
    };
    data: {
      verified: true;
    };
  };
  "POST /auth/email/change": {
    body: ChangeEmailInput;
    data: {
      sent: true;
    };
  };
  "POST /auth/email/change/confirm": {
    body: {
      token: string;
    };
    data: {
      changed: true;
    };
  };
  "POST /auth/password/forgot": {
    body: {
      email: string;
    };
    data: {
      message: string;
    };
  };
  "POST /auth/password/reset": {
    body: ResetPasswordInput;
    data: {
      reset: true;
    };
  };
  "POST /auth/password/change": {
    body: ChangePasswordInput;
    data: {
      changed: true;
    };
  };
  "GET /users/me": {
    data: User;
  };
  "PATCH /users/me": {
    body: UpdateProfileInput;
    data: User;
  };
  "DELETE /users/me": {
    body: {
      password: string;
    };
    empty: true;
  };
  "GET /me/orders": {
    query: PageQuery;
    page: CustomerOrder;
    meta: PageMeta;
  };
  "GET /me/orders/:orderId": {
    data: CustomerOrder;
  };
  "POST /me/orders/:orderId/cancel": {
    body: {
      reason?: string;
    };
    data: CustomerOrder;
  };
  "GET /me/orders/:orderId/invoice.pdf": {
    file: true;
  };
  "GET /me/orders/:orderId/credit-notes/:creditNoteId/pdf": {
    file: true;
  };
  "GET /me/notifications": {
    query: NotificationsQuery;
    page: Notification;
    meta: {
      nextCursor: null | string;
      unread: number;
    };
  };
  "POST /me/notifications/read-all": {
    empty: true;
  };
  "POST /me/notifications/:notificationId/read": {
    empty: true;
  };
  "POST /me/push-devices": {
    body: PushDeviceInput;
    empty: true;
  };
  "DELETE /me/push-devices": {
    body: {
      token: string;
    };
    empty: true;
  };
  "GET /me/addresses": {
    data: SavedAddress[];
  };
  "POST /me/addresses": {
    body: SaveAddressInput;
    data: SavedAddress;
  };
  "PATCH /me/addresses/:addressId": {
    body: UpdateAddressInput;
    data: SavedAddress;
  };
  "DELETE /me/addresses/:addressId": {
    empty: true;
  };
  "GET /me/referrals": {
    data: MyReferral[];
  };
  "GET /me/referrals/:referralId/entries": {
    query: PageQuery;
    page: CommissionEntry;
    meta: PageMeta;
  };
  "GET /me/trade-applications": {
    data: MyTradeApplication[];
  };
  "POST /me/trade-applications/:applicationId/withdraw": {
    empty: true;
  };
  "GET /invitations/preview": {
    query: {
      token: string;
    };
    data: InvitationPreview;
  };
  "POST /invitations/accept": {
    body: {
      token: string;
    };
    data: AcceptedInvitation;
  };
  "GET /shops": {
    query: ShopsQuery;
    page: ShopListing;
    meta: PageMeta;
  };
  "GET /shops/:shopSlug": {
    data: ShopInfo;
  };
  "GET /shops/:shopSlug/categories": {
    data: ShopCategory[];
  };
  "GET /shops/:shopSlug/pickup-locations": {
    data: PickupLocation[];
  };
  "GET /shops/:shopSlug/vehicles": {
    query: VehiclesQuery;
    data: VehicleOptions;
  };
  "GET /shops/:shopSlug/products": {
    query: ShopProductsQuery;
    page: PublicProduct;
    meta: {
      nextCursor: null | string;
      pricing: PricingMode;
    };
  };
  "GET /shops/:shopSlug/products/:productSlug": {
    data: PublicProduct;
    meta: {
      pricing: PricingMode;
    };
  };
  "POST /shops/:shopSlug/checkout/quote": {
    body: QuoteInput;
    data: Quote;
  };
  "POST /shops/:shopSlug/checkout": {
    body: CheckoutInput;
    headers: {
      "Idempotency-Key": string;
    };
    data: PlacedOrder;
  };
  "GET /shops/:shopSlug/orders/:orderId": {
    headers: {
      "X-Order-Token": string;
    };
    data: CustomerOrder;
  };
  "POST /shops/:shopSlug/orders/:orderId/cancel": {
    headers: {
      "X-Order-Token": string;
    };
    body: {
      reason?: string;
    };
    data: CustomerOrder;
  };
  "GET /shops/:shopSlug/orders/:orderId/invoice.pdf": {
    headers: {
      "X-Order-Token": string;
    };
    file: true;
  };
  "GET /shops/:shopSlug/orders/:orderId/credit-notes/:creditNoteId/pdf": {
    headers: {
      "X-Order-Token": string;
    };
    file: true;
  };
  "POST /shops/:shopSlug/contact": {
    body: ContactInput;
    data: {
      sent: true;
    };
  };
  "POST /shops/:shopSlug/trade-applications": {
    body: TradeApplicationInput;
    data: MyTradeApplication;
  };
  "POST /businesses": {
    body: CreateBusinessInput;
    data: AcceptedInvitation;
  };
  "GET /businesses": {
    data: AcceptedInvitation[];
  };
  "GET /businesses/:businessId": {
    data: AcceptedInvitation;
  };
  "PATCH /businesses/:businessId": {
    body: UpdateBusinessInput;
    data: AcceptedInvitation;
  };
  "GET /businesses/:businessId/members": {
    data: Member[];
  };
  "PATCH /businesses/:businessId/members/:userId": {
    body: {
      role: MemberRole;
    };
    data: Member;
  };
  "DELETE /businesses/:businessId/members/:userId": {
    empty: true;
  };
  "GET /businesses/:businessId/invitations": {
    data: Invitation[];
  };
  "POST /businesses/:businessId/invitations": {
    body: InviteInput;
    data: Invitation;
  };
  "DELETE /businesses/:businessId/invitations/:invitationId": {
    empty: true;
  };
  "GET /businesses/:businessId/audit-log": {
    query: PageQuery;
    page: AuditEvent;
    meta: PageMeta;
  };
  "GET /businesses/:businessId/categories": {
    data: ShopCategory[];
  };
  "POST /businesses/:businessId/categories": {
    body: CreateCategoryInput;
    data: ShopCategory;
  };
  "PATCH /businesses/:businessId/categories/:categoryId": {
    body: UpdateCategoryInput;
    data: ShopCategory;
  };
  "DELETE /businesses/:businessId/categories/:categoryId": {
    empty: true;
  };
  "GET /businesses/:businessId/products": {
    query: ProductsQuery;
    page: Product;
    meta: PageMeta;
  };
  "POST /businesses/:businessId/products": {
    body: CreateProductInput;
    data: Product;
  };
  "GET /businesses/:businessId/products/:productId": {
    data: Product;
  };
  "PATCH /businesses/:businessId/products/:productId": {
    body: UpdateProductInput;
    data: Product;
  };
  "DELETE /businesses/:businessId/products/:productId": {
    empty: true;
  };
  "PUT /businesses/:businessId/products/:productId/images": {
    body: {
      images: ProductImagesInput;
    };
    data: Product;
  };
  "POST /businesses/:businessId/products/:productId/variants": {
    body: CreateVariantInput;
    data: {
      id: string;
      sku: string;
      name: string;
      options: {
        [key: string]: string;
      };
      price: Money;
      compareAtPrice: null | Money;
      status: "ACTIVE" | "ARCHIVED";
      position: number;
      minOrderQuantity: number;
      reorderLevel: null | number;
    };
  };
  "PATCH /businesses/:businessId/products/:productId/variants/:variantId": {
    body: UpdateVariantInput;
    data: {
      id: string;
      sku: string;
      name: string;
      options: {
        [key: string]: string;
      };
      price: Money;
      compareAtPrice: null | Money;
      status: "ACTIVE" | "ARCHIVED";
      position: number;
      minOrderQuantity: number;
      reorderLevel: null | number;
    };
  };
  "GET /businesses/:businessId/catalog/export.csv": {
    file: true;
  };
  "POST /businesses/:businessId/catalog/import": {
    query: CatalogImportQuery;
    csv: string;
    data: CatalogImportResult;
  };
  "GET /businesses/:businessId/fitments/export.csv": {
    file: true;
  };
  "POST /businesses/:businessId/fitments/import": {
    query: CatalogImportQuery;
    csv: string;
    data: FitmentImportResult;
  };
  "POST /businesses/:businessId/uploads": {
    body: UploadRequestInput;
    data: UploadTicket;
  };
  "POST /businesses/:businessId/uploads/:uploadId/complete": {
    data: UploadedImage;
  };
  "GET /businesses/:businessId/price-lists": {
    data: PriceList[];
  };
  "POST /businesses/:businessId/price-lists": {
    body: CreatePriceListInput;
    data: PriceList;
  };
  "GET /businesses/:businessId/price-lists/:priceListId": {
    data: PriceListDetails;
  };
  "PATCH /businesses/:businessId/price-lists/:priceListId": {
    body: UpdatePriceListInput;
    data: PriceList;
  };
  "PUT /businesses/:businessId/price-lists/:priceListId/variants/:variantId": {
    body: {
      tiers: PriceTiersInput;
    };
    data: PriceListDetails;
  };
  "GET /businesses/:businessId/customers": {
    query: CustomersQuery;
    page: Customer;
    meta: PageMeta;
  };
  "POST /businesses/:businessId/customers": {
    body: AddCustomerInput;
    data: Customer;
  };
  "PATCH /businesses/:businessId/customers/:customerId": {
    body: UpdateCustomerInput;
    data: Customer;
  };
  "DELETE /businesses/:businessId/customers/:customerId": {
    empty: true;
  };
  "GET /businesses/:businessId/trade-applications": {
    query: TradeApplicationsQuery;
    page: MyTradeApplication;
    meta: PageMeta;
  };
  "POST /businesses/:businessId/trade-applications/:applicationId/approve": {
    body: ApproveApplicationInput;
    data: MyTradeApplication;
  };
  "POST /businesses/:businessId/trade-applications/:applicationId/reject": {
    body: {
      reason: string;
    };
    data: MyTradeApplication;
  };
  "GET /businesses/:businessId/promotions": {
    data: Promotion[];
  };
  "POST /businesses/:businessId/promotions": {
    body: CreatePromotionInput;
    data: Promotion;
  };
  "PATCH /businesses/:businessId/promotions/:promotionId": {
    body: UpdatePromotionInput;
    data: Promotion;
  };
  "GET /businesses/:businessId/referrals": {
    data: MyReferral[];
  };
  "POST /businesses/:businessId/referrals": {
    body: CreateReferralInput;
    data: MyReferral;
  };
  "PATCH /businesses/:businessId/referrals/:referralId": {
    body: UpdateReferralInput;
    data: MyReferral;
  };
  "GET /businesses/:businessId/referrals/:referralId/entries": {
    query: PageQuery;
    page: CommissionEntry;
    meta: PageMeta;
  };
  "POST /businesses/:businessId/referrals/:referralId/payouts": {
    body: PayoutInput;
    data: MyReferral;
  };
  "GET /businesses/:businessId/locations": {
    data: Location[];
  };
  "POST /businesses/:businessId/locations": {
    body: CreateLocationInput;
    data: Location;
  };
  "GET /businesses/:businessId/locations/:locationId": {
    data: Location;
  };
  "PATCH /businesses/:businessId/locations/:locationId": {
    body: UpdateLocationInput;
    data: Location;
  };
  "GET /businesses/:businessId/locations/:locationId/members": {
    data: LocationMember[];
  };
  "PUT /businesses/:businessId/locations/:locationId/members": {
    body: {
      userIds: string[];
    };
    data: LocationMember[];
  };
  "GET /businesses/:businessId/locations/:locationId/stock": {
    query: StockQuery;
    page: StockLine;
    meta: PageMeta;
  };
  "POST /businesses/:businessId/locations/:locationId/stock/receipts": {
    body: ReceiveStockInput;
    empty: true;
  };
  "POST /businesses/:businessId/locations/:locationId/stock/adjustments": {
    body: AdjustStockInput;
    empty: true;
  };
  "GET /businesses/:businessId/inventory/variants/:variantId": {
    data: VariantStock;
  };
  "GET /businesses/:businessId/stock-movements": {
    query: StockMovementsQuery;
    page: StockMovement;
    meta: PageMeta;
  };
  "GET /businesses/:businessId/transfers": {
    query: TransfersQuery;
    page: Transfer;
    meta: PageMeta;
  };
  "POST /businesses/:businessId/transfers": {
    body: CreateTransferInput;
    data: Transfer;
  };
  "GET /businesses/:businessId/transfers/:transferId": {
    data: Transfer;
  };
  "POST /businesses/:businessId/transfers/:transferId/receive": {
    data: Transfer;
  };
  "POST /businesses/:businessId/transfers/:transferId/cancel": {
    data: Transfer;
  };
  "GET /businesses/:businessId/orders": {
    query: BusinessOrdersQuery;
    page: StaffOrder;
    meta: PageMeta;
  };
  "GET /businesses/:businessId/orders/:orderId": {
    data: StaffOrder;
  };
  "POST /businesses/:businessId/orders/:orderId/confirm": {
    body: {
      note?: string;
    };
    data: StaffOrder;
  };
  "POST /businesses/:businessId/orders/:orderId/ready": {
    body: {
      note?: string;
    };
    data: StaffOrder;
  };
  "POST /businesses/:businessId/orders/:orderId/dispatch": {
    body: {
      note?: string;
    };
    data: StaffOrder;
  };
  "POST /businesses/:businessId/orders/:orderId/complete": {
    body: {
      note?: string;
    };
    data: StaffOrder;
  };
  "POST /businesses/:businessId/orders/:orderId/cancel": {
    body: {
      reason: string;
    };
    data: StaffOrder;
  };
  "POST /businesses/:businessId/orders/:orderId/reject": {
    body: {
      reason: string;
    };
    empty: true;
  };
  "POST /businesses/:businessId/orders/:orderId/reassign": {
    body: {
      locationId: string;
    };
    data: StaffOrder;
  };
  "POST /businesses/:businessId/orders/:orderId/amend": {
    body: AmendOrderInput;
    data: StaffOrder;
  };
  "GET /businesses/:businessId/invoices": {
    query: PageQuery;
    page: InvoiceSummary;
    meta: PageMeta;
  };
  "GET /businesses/:businessId/invoices/:invoiceId": {
    data: InvoiceSummary;
  };
  "GET /businesses/:businessId/invoices/:invoiceId/pdf": {
    file: true;
  };
  "POST /businesses/:businessId/orders/:orderId/returns": {
    body: ReturnInput;
    data: CreditNote;
  };
  "GET /businesses/:businessId/credit-notes": {
    query: PageQuery;
    page: CreditNote;
    meta: PageMeta;
  };
  "GET /businesses/:businessId/credit-notes/:creditNoteId/pdf": {
    file: true;
  };
  "GET /businesses/:businessId/reports/sales": {
    query: SalesQuery;
    data: SalesReport;
  };
  "GET /businesses/:businessId/reports/low-stock": {
    query: {
      locationId?: string;
    };
    data: LowStockItem[];
  };
  "GET /admin/stats": {
    data: PlatformStats;
  };
  "GET /admin/businesses": {
    query: AdminBusinessesQuery;
    page: AdminBusiness;
    meta: PageMeta;
  };
  "GET /admin/businesses/:id": {
    data: AdminBusinessDetail;
  };
  "PATCH /admin/businesses/:id/status": {
    body: BusinessStatusInput;
    empty: true;
  };
  "GET /admin/users": {
    query: AdminUsersQuery;
    page: AdminUser;
    meta: PageMeta;
  };
  "GET /admin/users/:id": {
    data: AdminUserDetail;
  };
  "PATCH /admin/users/:id/status": {
    body: UserStatusInput;
    empty: true;
  };
  "PATCH /admin/users/:id/platform-role": {
    body: PlatformRoleInput;
    empty: true;
  };
  "POST /admin/users/:id/sign-out": {
    body: AdminReasonInput;
    empty: true;
  };
  "POST /admin/users/:id/verify-email": {
    body: AdminReasonInput;
    empty: true;
  };
  "POST /admin/users/:id/password-reset": {
    body: AdminReasonInput;
    empty: true;
  };
  "GET /admin/orders": {
    query: AdminOrdersQuery;
    page: AdminOrder;
    meta: PageMeta;
  };
  "GET /admin/orders/:id": {
    data: AdminOrderDetail;
  };
  "GET /admin/emails": {
    query: AdminEmailsQuery;
    page: AdminEmail;
    meta: PageMeta;
  };
  "POST /admin/emails/:id/retry": {
    empty: true;
  };
  "GET /admin/audit-log": {
    query: AdminAuditQuery;
    page: AuditEvent;
    meta: PageMeta;
  };
};
