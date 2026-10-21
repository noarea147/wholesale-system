/**
 * The API's public contract, as clients receive it over JSON. Types only: nothing here runs.
 *
 * Everything is derived from the services (responses) and the zod schemas (requests), so the
 * contract cannot drift from the code: change a DTO and every client that relies on it stops compiling.
 * The SDK (`platform/sdk`) re-exports these types.
 */
import type { z } from "zod";
import type { Page } from "./lib/pagination.js";
import type { Money as MoneyDto } from "./lib/money.js";
import type { AdminService } from "./modules/admin/admin.service.js";
import type * as admin from "./modules/admin/admin.schemas.js";
import type { AuthResult, IssuedSession } from "./modules/auth/auth.service.js";
import type * as auth from "./modules/auth/auth.schemas.js";
import type { toCheckoutSettings } from "./modules/businesses/business.dto.js";
import type { BusinessService } from "./modules/businesses/business.service.js";
import type * as businesses from "./modules/businesses/business.schemas.js";
import type { CatalogCsvService } from "./modules/catalog/csv/catalog-csv.service.js";
import type { FitmentService } from "./modules/fitments/fitment.service.js";
import type * as csv from "./modules/catalog/csv/catalog-csv.schemas.js";
import type { CategoryService } from "./modules/catalog/categories/category.service.js";
import type * as categories from "./modules/catalog/categories/category.schemas.js";
import type { ProductService } from "./modules/catalog/products/product.service.js";
import type * as products from "./modules/catalog/products/product.schemas.js";
import type { CustomerService } from "./modules/customers/customer.service.js";
import type * as customers from "./modules/customers/customer.schemas.js";
import type { InventoryService } from "./modules/inventory/inventory.service.js";
import type { TransferService } from "./modules/inventory/transfer.service.js";
import type * as inventory from "./modules/inventory/inventory.schemas.js";
import type { InvitationService } from "./modules/invitations/invitation.service.js";
import type * as invitations from "./modules/invitations/invitation.schemas.js";
import type { InvoiceService } from "./modules/invoices/invoice.service.js";
import type { LocationService } from "./modules/locations/location.service.js";
import type * as locations from "./modules/locations/location.schemas.js";
import type { UploadService } from "./modules/media/upload.service.js";
import type * as uploads from "./modules/media/upload.schemas.js";
import type { NotificationService } from "./modules/notifications/notification.service.js";
import type * as notifications from "./modules/notifications/notification.schemas.js";
import type { CheckoutService } from "./modules/orders/checkout.service.js";
import type { OrderService } from "./modules/orders/order.service.js";
import type * as orders from "./modules/orders/order.schemas.js";
import type { PriceListService } from "./modules/pricing/price-list.service.js";
import type * as pricing from "./modules/pricing/price-list.schemas.js";
import type { PromotionService } from "./modules/promotions/promotion.service.js";
import type * as promotions from "./modules/promotions/promotion.schemas.js";
import type { ReferralService } from "./modules/referrals/referral.service.js";
import type * as referrals from "./modules/referrals/referral.schemas.js";
import type { StorefrontService } from "./modules/storefront/storefront.service.js";
import type * as storefront from "./modules/storefront/storefront.schemas.js";
import type { TradeApplicationService } from "./modules/trade/trade-application.service.js";
import type * as trade from "./modules/trade/trade-application.schemas.js";
import type { UserService } from "./modules/users/user.service.js";
import type { ReturnService } from "./modules/returns/return.service.js";
import type { ReportService } from "./modules/reports/report.service.js";
import type * as reports from "./modules/reports/report.schemas.js";
import type * as contact from "./modules/contact/contact.schemas.js";
import type { AddressService } from "./modules/addresses/address.service.js";
import type * as addresses from "./modules/addresses/address.schemas.js";
import type * as returns from "./modules/returns/return.schemas.js";
import type * as users from "./modules/users/user.schemas.js";

// ─────────────── Helpers ───────────────

/** What JSON.stringify makes of a value: dates become ISO strings. */
export type Wire<T> = T extends Date
  ? string
  : T extends readonly [unknown, ...unknown[]]
    ? { [K in keyof T]: Wire<T[K]> }
    : T extends readonly (infer U)[]
    ? Wire<U>[]
    : T extends object
      ? { [K in keyof T]: Wire<T[K]> }
      : T;

/** The JSON a service method's result becomes. */
type Returns<S, M extends keyof S> = S[M] extends (...args: never[]) => infer R ? Wire<Awaited<R>> : never;
/** One element of a list or a page returned by a service method. */
type ItemOf<S, M extends keyof S> =
  Returns<S, M> extends { items: (infer I)[] } ? I : Returns<S, M> extends (infer I)[] ? I : never;
/** What a client sends in a body: the schema's INPUT type (before defaults and transforms). */
type In<Schema extends z.ZodType> = z.input<Schema>;
/** Query parameters as the client thinks of them (numbers, booleans); all optional — the server has defaults. */
type Query<Schema extends z.ZodType> = Partial<z.output<Schema>>;

/** An amount in minor units (millimes for TND, cents for EUR) with its ISO currency. */
export type Money = Wire<MoneyDto>;
export type PageQuery = { cursor?: string; limit?: number };
export type PageMeta = { nextCursor: Page<unknown>["nextCursor"] };

/** Error body of every non-2xx JSON response. */
export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}

// ─────────────── Accounts ───────────────

export type User = Returns<UserService, "getById">;
/** Register/login answer. `refreshToken` is only present for mobile clients (web gets an httpOnly cookie). */
export type AuthSession = Wire<Pick<AuthResult, "user" | "accessToken" | "accessTokenExpiresIn"> & { refreshToken?: string }>;
export type RefreshedSession = Wire<Pick<IssuedSession, "accessToken" | "accessTokenExpiresIn"> & { refreshToken?: string }>;
export type RegisterInput = In<typeof auth.registerSchema>;
export type LoginInput = In<typeof auth.loginSchema>;
export type ChangePasswordInput = In<typeof auth.changePasswordSchema>;
export type ResetPasswordInput = In<typeof auth.resetPasswordSchema>;
export type ChangeEmailInput = In<typeof users.changeEmailSchema>;
export type UpdateProfileInput = In<typeof users.updateProfileSchema>;

export type Notification = ItemOf<NotificationService, "list">;
export type NotificationsQuery = Query<typeof notifications.listQuerySchema>;
export type PushDeviceInput = In<typeof notifications.deviceSchema>;

// ─────────────── Public shop ───────────────

export type ShopInfo = { name: string; slug: string; currency: string; checkout: Wire<ReturnType<typeof toCheckoutSettings>> };
export type ShopCategory = ItemOf<StorefrontService, "categories">;
export type PickupLocation = ItemOf<StorefrontService, "pickupLocations">;
export type PublicProduct = ItemOf<StorefrontService, "products">;
export type PricingMode = Returns<StorefrontService, "products">["pricing"];
export type ShopProductsQuery = Query<typeof storefront.listQuerySchema>;

export type QuoteInput = In<typeof orders.quoteSchema>;
export type Quote = Returns<CheckoutService, "quote">;
export type CheckoutInput = In<typeof orders.checkoutSchema>;
/** `accessToken` lets a guest open the order later (store it with the order link). */
export type PlacedOrder = Omit<Returns<CheckoutService, "place">, "created">;
export type CustomerOrder = Returns<OrderService, "getMine">;

export type TradeApplicationInput = In<typeof trade.applySchema>;
export type MyTradeApplication = ItemOf<TradeApplicationService, "listMine">;
export type MyReferral = ItemOf<ReferralService, "listMine">;
export type CommissionEntry = ItemOf<ReferralService, "entries">;

export type InvitationPreview = Returns<InvitationService, "preview">;
export type AcceptedInvitation = Returns<InvitationService, "accept">;

// ─────────────── Business management ───────────────

export type MyBusiness = ItemOf<BusinessService, "listMine">;
export type Business = Returns<BusinessService, "get">;
export type CreateBusinessInput = In<typeof businesses.createBusinessSchema>;
export type UpdateBusinessInput = In<typeof businesses.updateBusinessSchema>;
export type Member = ItemOf<BusinessService, "listMembers">;
export type MemberRole = In<typeof businesses.changeMemberRoleSchema>["role"];
export type Invitation = ItemOf<InvitationService, "listOpen">;
export type InviteInput = In<typeof invitations.inviteSchema>;

export type Category = ItemOf<CategoryService, "list">;
export type CreateCategoryInput = In<typeof categories.createCategorySchema>;
export type UpdateCategoryInput = In<typeof categories.updateCategorySchema>;

export type Product = Returns<ProductService, "get">;
export type ProductsQuery = Query<typeof products.listProductsQuerySchema>;
export type CreateProductInput = In<typeof products.createProductSchema>;
export type UpdateProductInput = In<typeof products.updateProductSchema>;
export type CreateVariantInput = In<typeof products.createVariantSchema>;
export type UpdateVariantInput = In<typeof products.updateVariantSchema>;
export type ProductImagesInput = In<typeof products.replaceImagesSchema>["images"];
export type CatalogImportResult = Returns<CatalogCsvService, "import">;
export type CatalogImportQuery = Query<typeof csv.importQuerySchema>;
export type FitmentImportResult = Returns<FitmentService, "import">;
export type VehicleOptions = Returns<StorefrontService, "vehicles">;
export type VehiclesQuery = Query<typeof storefront.vehiclesQuerySchema>;

export type UploadRequestInput = In<typeof uploads.requestUploadSchema>;
export type UploadTicket = Returns<UploadService, "request">;
export type UploadedImage = Returns<UploadService, "complete">;

export type PriceList = ItemOf<PriceListService, "list">;
export type PriceListDetails = Returns<PriceListService, "get">;
export type CreatePriceListInput = In<typeof pricing.createPriceListSchema>;
export type UpdatePriceListInput = In<typeof pricing.updatePriceListSchema>;
export type PriceTiersInput = In<typeof pricing.setTiersSchema>["tiers"];
export type PriceTiersResult = Returns<PriceListService, "setTiers">;

export type Customer = ItemOf<CustomerService, "list">;
export type CustomersQuery = Query<typeof customers.listCustomersQuerySchema>;
export type AddCustomerInput = In<typeof customers.addCustomerSchema>;
export type UpdateCustomerInput = In<typeof customers.updateCustomerSchema>;

export type Location = ItemOf<LocationService, "list">;
export type LocationDetails = Returns<LocationService, "get">;
export type CreateLocationInput = In<typeof locations.createLocationSchema>;
export type UpdateLocationInput = In<typeof locations.updateLocationSchema>;
export type LocationMember = ItemOf<LocationService, "listMembers">;

export type StockLine = ItemOf<InventoryService, "stockAtLocation">;
export type StockQuery = Query<typeof inventory.listStockQuerySchema>;
export type VariantStock = Returns<InventoryService, "stockForVariant">;
export type ReceiveStockInput = In<typeof inventory.receiveStockSchema>;
export type AdjustStockInput = In<typeof inventory.adjustStockSchema>;
export type StockMovement = ItemOf<InventoryService, "movements">;
export type StockMovementsQuery = Query<typeof inventory.listMovementsQuerySchema>;
export type Transfer = Returns<TransferService, "get">;
export type TransferSummary = ItemOf<TransferService, "list">;
export type TransfersQuery = Query<typeof inventory.listTransfersQuerySchema>;
export type CreateTransferInput = In<typeof inventory.createTransferSchema>;

export type StaffOrder = Returns<OrderService, "getForBusiness">;
export type BusinessOrdersQuery = Query<typeof orders.listOrdersQuerySchema>;

export type Promotion = ItemOf<PromotionService, "list">;
export type CreatePromotionInput = In<typeof promotions.createPromotionSchema>;
export type UpdatePromotionInput = In<typeof promotions.updatePromotionSchema>;

export type Referral = ItemOf<ReferralService, "list">;
export type CreateReferralInput = In<typeof referrals.createReferralSchema>;
export type UpdateReferralInput = In<typeof referrals.updateReferralSchema>;
export type PayoutInput = In<typeof referrals.payoutSchema>;
export type PayoutResult = Returns<ReferralService, "recordPayout">;

export type TradeApplication = ItemOf<TradeApplicationService, "list">;
export type TradeApplicationsQuery = Query<typeof trade.listQuerySchema>;
export type ApproveApplicationInput = In<typeof trade.approveSchema>;

export type InvoiceSummary = ItemOf<InvoiceService, "list">;
export type Invoice = Returns<InvoiceService, "get">;

export type AuditEvent = ItemOf<AdminService, "auditLog">;
export type CreditNote = Returns<ReturnService, "create">;
export type SavedAddress = Returns<AddressService, "create">;
export type SaveAddressInput = In<typeof addresses.createAddressSchema>;
export type UpdateAddressInput = In<typeof addresses.updateAddressSchema>;
export type SalesReport = Returns<ReportService, "sales">;
export type SalesQuery = Query<typeof reports.salesQuerySchema>;
export type LowStockItem = ItemOf<ReportService, "lowStock">;
export type ReturnInput = In<typeof returns.returnSchema>;
export type AmendOrderInput = In<typeof orders.amendSchema>;
export type ContactInput = In<typeof contact.contactSchema>;
export type ShopListing = { name: string; slug: string };
export type ShopsQuery = Query<typeof storefront.shopsQuerySchema>;

// ─────────────── Platform admin ───────────────

export type PlatformStats = Returns<AdminService, "stats">;
export type AdminBusiness = ItemOf<AdminService, "listBusinesses">;
export type AdminUser = ItemOf<AdminService, "listUsers">;
export type AdminBusinessesQuery = Query<typeof admin.businessesQuerySchema>;
export type AdminUsersQuery = Query<typeof admin.usersQuerySchema>;
export type AdminAuditQuery = Query<typeof admin.auditQuerySchema>;
export type AdminBusinessDetail = Returns<AdminService, "businessDetail">;
export type AdminUserDetail = Returns<AdminService, "userDetail">;
export type AdminOrder = ItemOf<AdminService, "listOrders">;
export type AdminOrdersQuery = Query<typeof admin.ordersQuerySchema>;
export type AdminOrderDetail = Returns<AdminService, "orderDetail">;
export type AdminEmail = ItemOf<AdminService, "listEmails">;
export type AdminEmailsQuery = Query<typeof admin.emailsQuerySchema>;
export type AdminReasonInput = In<typeof admin.reasonBodySchema>;
export type PlatformRoleInput = In<typeof admin.platformRoleSchema>;
export type BusinessStatusInput = In<typeof admin.businessStatusSchema>;
export type UserStatusInput = In<typeof admin.userStatusSchema>;

// ─────────────── Every endpoint ───────────────
//
// What each route takes and answers. The SDK calls routes by these keys, so a path typo or a wrong
// type does not compile. `tests/sdk-contracts.test.ts` checks the keys against the real routes.
//
//   data   → 200/201 `{ data }`          page  → `{ data: [...], meta: { nextCursor, … } }` (item type)
//   empty  → 202/204, nothing to read    file  → a download (PDF, CSV)
//   body   → JSON body   csv → text/csv body   query → query string   headers → required headers

type Ok<T> = { data: T };
type Paged<T, Meta = PageMeta> = { page: T; meta: Meta };
type Empty = { empty: true };
type File = { file: true };
type OrderToken = { "X-Order-Token": string };

export interface Endpoints {
  // Accounts
  "POST /auth/register": { body: RegisterInput } & Ok<AuthSession>;
  "POST /auth/login": { body: LoginInput } & Ok<AuthSession>;
  "POST /auth/refresh": { body: In<typeof auth.refreshBodySchema> } & Ok<RefreshedSession>;
  "POST /auth/logout": { body: In<typeof auth.refreshBodySchema> } & Empty;
  "POST /auth/logout-all": Empty;
  "POST /auth/email/verification": Ok<{ sent: true }>;
  "POST /auth/email/verify": { body: In<typeof auth.verifyEmailSchema> } & Ok<{ verified: true }>;
  "POST /auth/email/change": { body: ChangeEmailInput } & Ok<{ sent: true }>;
  "POST /auth/email/change/confirm": { body: In<typeof auth.verifyEmailSchema> } & Ok<{ changed: true }>;
  "POST /auth/password/forgot": { body: In<typeof auth.forgotPasswordSchema> } & Ok<{ message: string }>;
  "POST /auth/password/reset": { body: ResetPasswordInput } & Ok<{ reset: true }>;
  "POST /auth/password/change": { body: ChangePasswordInput } & Ok<{ changed: true }>;
  "GET /users/me": Ok<User>;
  "PATCH /users/me": { body: UpdateProfileInput } & Ok<Returns<UserService, "updateProfile">>;
  "DELETE /users/me": { body: In<typeof users.deleteAccountSchema> } & Empty;

  // The signed-in customer
  "GET /me/orders": { query: PageQuery } & Paged<ItemOf<OrderService, "listMine">>;
  "GET /me/orders/:orderId": Ok<CustomerOrder>;
  "POST /me/orders/:orderId/cancel": { body: In<typeof orders.customerCancelSchema> } & Ok<Returns<OrderService, "cancelMine">>;
  "GET /me/orders/:orderId/invoice.pdf": File;
  "GET /me/orders/:orderId/credit-notes/:creditNoteId/pdf": File;
  "GET /me/notifications": { query: NotificationsQuery } & Paged<Notification, PageMeta & { unread: number }>;
  "POST /me/notifications/read-all": Empty;
  "POST /me/notifications/:notificationId/read": Empty;
  "POST /me/push-devices": { body: PushDeviceInput } & Empty;
  "DELETE /me/push-devices": { body: In<typeof notifications.removeDeviceSchema> } & Empty;
  "GET /me/addresses": Ok<SavedAddress[]>;
  "POST /me/addresses": { body: SaveAddressInput } & Ok<SavedAddress>;
  "PATCH /me/addresses/:addressId": { body: UpdateAddressInput } & Ok<SavedAddress>;
  "DELETE /me/addresses/:addressId": Empty;
  "GET /me/referrals": Ok<MyReferral[]>;
  "GET /me/referrals/:referralId/entries": { query: PageQuery } & Paged<ItemOf<ReferralService, "myEntries">>;
  "GET /me/trade-applications": Ok<MyTradeApplication[]>;
  "POST /me/trade-applications/:applicationId/withdraw": Empty;
  "GET /invitations/preview": { query: In<typeof invitations.tokenQuerySchema> } & Ok<InvitationPreview>;
  "POST /invitations/accept": { body: In<typeof invitations.tokenSchema> } & Ok<AcceptedInvitation>;

  // Public shop
  "GET /shops": { query: ShopsQuery } & Paged<ShopListing>;
  "GET /shops/:shopSlug": Ok<ShopInfo>;
  "GET /shops/:shopSlug/categories": Ok<ShopCategory[]>;
  "GET /shops/:shopSlug/pickup-locations": Ok<PickupLocation[]>;
  "GET /shops/:shopSlug/vehicles": { query: VehiclesQuery } & Ok<VehicleOptions>;
  "GET /shops/:shopSlug/products": { query: ShopProductsQuery } & Paged<PublicProduct, PageMeta & { pricing: PricingMode }>;
  "GET /shops/:shopSlug/products/:productSlug": Ok<Returns<StorefrontService, "product">["product"]> & { meta: { pricing: PricingMode } };
  "POST /shops/:shopSlug/checkout/quote": { body: QuoteInput } & Ok<Quote>;
  "POST /shops/:shopSlug/checkout": { body: CheckoutInput; headers: { "Idempotency-Key": string } } & Ok<PlacedOrder>;
  "GET /shops/:shopSlug/orders/:orderId": { headers: OrderToken } & Ok<Returns<OrderService, "getAsGuest">>;
  "POST /shops/:shopSlug/orders/:orderId/cancel": { headers: OrderToken; body: In<typeof orders.customerCancelSchema> } & Ok<Returns<OrderService, "cancelAsGuest">>;
  "GET /shops/:shopSlug/orders/:orderId/invoice.pdf": { headers: OrderToken } & File;
  "GET /shops/:shopSlug/orders/:orderId/credit-notes/:creditNoteId/pdf": { headers: OrderToken } & File;
  "POST /shops/:shopSlug/contact": { body: ContactInput } & Ok<{ sent: true }>;
  "POST /shops/:shopSlug/trade-applications": { body: TradeApplicationInput } & Ok<Returns<TradeApplicationService, "apply">>;

  // Businesses and team
  "POST /businesses": { body: CreateBusinessInput } & Ok<Returns<BusinessService, "create">>;
  "GET /businesses": Ok<MyBusiness[]>;
  "GET /businesses/:businessId": Ok<Business>;
  "PATCH /businesses/:businessId": { body: UpdateBusinessInput } & Ok<Returns<BusinessService, "update">>;
  "GET /businesses/:businessId/members": Ok<Member[]>;
  "PATCH /businesses/:businessId/members/:userId": { body: In<typeof businesses.changeMemberRoleSchema> } & Ok<Returns<BusinessService, "changeMemberRole">>;
  "DELETE /businesses/:businessId/members/:userId": Empty;
  "GET /businesses/:businessId/invitations": Ok<Invitation[]>;
  "POST /businesses/:businessId/invitations": { body: InviteInput } & Ok<Returns<InvitationService, "invite">>;
  "DELETE /businesses/:businessId/invitations/:invitationId": Empty;
  "GET /businesses/:businessId/audit-log": { query: PageQuery } & Paged<AuditEvent>;

  // Catalog
  "GET /businesses/:businessId/categories": Ok<Category[]>;
  "POST /businesses/:businessId/categories": { body: CreateCategoryInput } & Ok<Returns<CategoryService, "create">>;
  "PATCH /businesses/:businessId/categories/:categoryId": { body: UpdateCategoryInput } & Ok<Returns<CategoryService, "update">>;
  "DELETE /businesses/:businessId/categories/:categoryId": Empty;
  "GET /businesses/:businessId/products": { query: ProductsQuery } & Paged<ItemOf<ProductService, "list">>;
  "POST /businesses/:businessId/products": { body: CreateProductInput } & Ok<Returns<ProductService, "create">>;
  "GET /businesses/:businessId/products/:productId": Ok<Product>;
  "PATCH /businesses/:businessId/products/:productId": { body: UpdateProductInput } & Ok<Returns<ProductService, "update">>;
  "DELETE /businesses/:businessId/products/:productId": Empty;
  "PUT /businesses/:businessId/products/:productId/images": { body: In<typeof products.replaceImagesSchema> } & Ok<Returns<ProductService, "replaceImages">>;
  "POST /businesses/:businessId/products/:productId/variants": { body: CreateVariantInput } & Ok<Returns<ProductService, "addVariant">>;
  "PATCH /businesses/:businessId/products/:productId/variants/:variantId": { body: UpdateVariantInput } & Ok<Returns<ProductService, "updateVariant">>;
  "GET /businesses/:businessId/catalog/export.csv": File;
  "POST /businesses/:businessId/catalog/import": { query: CatalogImportQuery; csv: string } & Ok<CatalogImportResult>;
  "GET /businesses/:businessId/fitments/export.csv": File;
  "POST /businesses/:businessId/fitments/import": { query: CatalogImportQuery; csv: string } & Ok<FitmentImportResult>;
  "POST /businesses/:businessId/uploads": { body: UploadRequestInput } & Ok<UploadTicket>;
  "POST /businesses/:businessId/uploads/:uploadId/complete": Ok<UploadedImage>;

  // Prices and customers
  "GET /businesses/:businessId/price-lists": Ok<PriceList[]>;
  "POST /businesses/:businessId/price-lists": { body: CreatePriceListInput } & Ok<Returns<PriceListService, "create">>;
  "GET /businesses/:businessId/price-lists/:priceListId": Ok<PriceListDetails>;
  "PATCH /businesses/:businessId/price-lists/:priceListId": { body: UpdatePriceListInput } & Ok<Returns<PriceListService, "update">>;
  "PUT /businesses/:businessId/price-lists/:priceListId/variants/:variantId": { body: In<typeof pricing.setTiersSchema> } & Ok<PriceTiersResult>;
  "GET /businesses/:businessId/customers": { query: CustomersQuery } & Paged<Customer>;
  "POST /businesses/:businessId/customers": { body: AddCustomerInput } & Ok<Returns<CustomerService, "add">>;
  "PATCH /businesses/:businessId/customers/:customerId": { body: UpdateCustomerInput } & Ok<Returns<CustomerService, "update">>;
  "DELETE /businesses/:businessId/customers/:customerId": Empty;
  "GET /businesses/:businessId/trade-applications": { query: TradeApplicationsQuery } & Paged<TradeApplication>;
  "POST /businesses/:businessId/trade-applications/:applicationId/approve": { body: ApproveApplicationInput } & Ok<Returns<TradeApplicationService, "approve">>;
  "POST /businesses/:businessId/trade-applications/:applicationId/reject": { body: In<typeof trade.rejectSchema> } & Ok<Returns<TradeApplicationService, "reject">>;
  "GET /businesses/:businessId/promotions": Ok<Promotion[]>;
  "POST /businesses/:businessId/promotions": { body: CreatePromotionInput } & Ok<Returns<PromotionService, "create">>;
  "PATCH /businesses/:businessId/promotions/:promotionId": { body: UpdatePromotionInput } & Ok<Returns<PromotionService, "update">>;
  "GET /businesses/:businessId/referrals": Ok<Referral[]>;
  "POST /businesses/:businessId/referrals": { body: CreateReferralInput } & Ok<Returns<ReferralService, "create">>;
  "PATCH /businesses/:businessId/referrals/:referralId": { body: UpdateReferralInput } & Ok<Returns<ReferralService, "update">>;
  "GET /businesses/:businessId/referrals/:referralId/entries": { query: PageQuery } & Paged<CommissionEntry>;
  "POST /businesses/:businessId/referrals/:referralId/payouts": { body: PayoutInput } & Ok<PayoutResult>;

  // Locations and stock
  "GET /businesses/:businessId/locations": Ok<Location[]>;
  "POST /businesses/:businessId/locations": { body: CreateLocationInput } & Ok<Returns<LocationService, "create">>;
  "GET /businesses/:businessId/locations/:locationId": Ok<LocationDetails>;
  "PATCH /businesses/:businessId/locations/:locationId": { body: UpdateLocationInput } & Ok<Returns<LocationService, "update">>;
  "GET /businesses/:businessId/locations/:locationId/members": Ok<LocationMember[]>;
  "PUT /businesses/:businessId/locations/:locationId/members": { body: In<typeof locations.setLocationMembersSchema> } & Ok<Returns<LocationService, "setMembers">>;
  "GET /businesses/:businessId/locations/:locationId/stock": { query: StockQuery } & Paged<StockLine>;
  "POST /businesses/:businessId/locations/:locationId/stock/receipts": { body: ReceiveStockInput } & Empty;
  "POST /businesses/:businessId/locations/:locationId/stock/adjustments": { body: AdjustStockInput } & Empty;
  "GET /businesses/:businessId/inventory/variants/:variantId": Ok<VariantStock>;
  "GET /businesses/:businessId/stock-movements": { query: StockMovementsQuery } & Paged<StockMovement>;
  "GET /businesses/:businessId/transfers": { query: TransfersQuery } & Paged<TransferSummary>;
  "POST /businesses/:businessId/transfers": { body: CreateTransferInput } & Ok<Returns<TransferService, "create">>;
  "GET /businesses/:businessId/transfers/:transferId": Ok<Transfer>;
  "POST /businesses/:businessId/transfers/:transferId/receive": Ok<Returns<TransferService, "receive">>;
  "POST /businesses/:businessId/transfers/:transferId/cancel": Ok<Returns<TransferService, "cancel">>;

  // Order desk
  "GET /businesses/:businessId/orders": { query: BusinessOrdersQuery } & Paged<ItemOf<OrderService, "listForBusiness">>;
  "GET /businesses/:businessId/orders/:orderId": Ok<StaffOrder>;
  "POST /businesses/:businessId/orders/:orderId/confirm": { body: In<typeof orders.staffActionSchema> } & Ok<Returns<OrderService, "actAsStaff">>;
  "POST /businesses/:businessId/orders/:orderId/ready": { body: In<typeof orders.staffActionSchema> } & Ok<Returns<OrderService, "actAsStaff">>;
  "POST /businesses/:businessId/orders/:orderId/dispatch": { body: In<typeof orders.staffActionSchema> } & Ok<Returns<OrderService, "actAsStaff">>;
  "POST /businesses/:businessId/orders/:orderId/complete": { body: In<typeof orders.staffActionSchema> } & Ok<Returns<OrderService, "actAsStaff">>;
  "POST /businesses/:businessId/orders/:orderId/cancel": { body: In<typeof orders.staffCancelSchema> } & Ok<Returns<OrderService, "actAsStaff">>;
  "POST /businesses/:businessId/orders/:orderId/reject": { body: In<typeof orders.rejectSchema> } & Empty;
  "POST /businesses/:businessId/orders/:orderId/reassign": { body: In<typeof orders.reassignSchema> } & Ok<StaffOrder>;
  "POST /businesses/:businessId/orders/:orderId/amend": { body: AmendOrderInput } & Ok<StaffOrder>;
  "GET /businesses/:businessId/invoices": { query: PageQuery } & Paged<InvoiceSummary>;
  "GET /businesses/:businessId/invoices/:invoiceId": Ok<Invoice>;
  "GET /businesses/:businessId/invoices/:invoiceId/pdf": File;
  "POST /businesses/:businessId/orders/:orderId/returns": { body: ReturnInput } & Ok<CreditNote>;
  "GET /businesses/:businessId/credit-notes": { query: PageQuery } & Paged<CreditNote>;
  "GET /businesses/:businessId/credit-notes/:creditNoteId/pdf": File;
  "GET /businesses/:businessId/reports/sales": { query: SalesQuery } & Ok<SalesReport>;
  "GET /businesses/:businessId/reports/low-stock": { query: Query<typeof reports.lowStockQuerySchema> } & Ok<LowStockItem[]>;

  // Platform admin
  "GET /admin/stats": Ok<PlatformStats>;
  "GET /admin/businesses": { query: AdminBusinessesQuery } & Paged<AdminBusiness>;
  "GET /admin/businesses/:id": Ok<AdminBusinessDetail>;
  "PATCH /admin/businesses/:id/status": { body: BusinessStatusInput } & Empty;
  "GET /admin/users": { query: AdminUsersQuery } & Paged<AdminUser>;
  "GET /admin/users/:id": Ok<AdminUserDetail>;
  "PATCH /admin/users/:id/status": { body: UserStatusInput } & Empty;
  "PATCH /admin/users/:id/platform-role": { body: PlatformRoleInput } & Empty;
  "POST /admin/users/:id/sign-out": { body: AdminReasonInput } & Empty;
  "POST /admin/users/:id/verify-email": { body: AdminReasonInput } & Empty;
  "POST /admin/users/:id/password-reset": { body: AdminReasonInput } & Empty;
  "GET /admin/orders": { query: AdminOrdersQuery } & Paged<AdminOrder>;
  "GET /admin/orders/:id": Ok<AdminOrderDetail>;
  "GET /admin/emails": { query: AdminEmailsQuery } & Paged<AdminEmail>;
  "POST /admin/emails/:id/retry": Empty;
  "GET /admin/audit-log": { query: AdminAuditQuery } & Paged<AuditEvent>;
}
