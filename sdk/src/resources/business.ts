import type {
  AddCustomerInput,
  AdjustStockInput,
  AmendOrderInput,
  ApproveApplicationInput,
  BusinessOrdersQuery,
  CatalogImportQuery,
  CreateCategoryInput,
  CreateLocationInput,
  CreatePriceListInput,
  CreateProductInput,
  CreatePromotionInput,
  CreateReferralInput,
  CreateTransferInput,
  CreateVariantInput,
  CustomersQuery,
  InviteInput,
  MemberRole,
  PageQuery,
  PayoutInput,
  PriceTiersInput,
  ProductImagesInput,
  ProductsQuery,
  ReceiveStockInput,
  ReturnInput,
  SalesQuery,
  StockMovementsQuery,
  StockQuery,
  TradeApplicationsQuery,
  TransfersQuery,
  UpdateBusinessInput,
  UpdateCategoryInput,
  UpdateCustomerInput,
  UpdateLocationInput,
  UpdatePriceListInput,
  UpdateProductInput,
  UpdatePromotionInput,
  UpdateReferralInput,
  UpdateVariantInput,
  UploadedImage,
  UploadRequestInput,
} from "../contracts";
import type { Http } from "../http";

/** A file to upload: a browser File/Blob, or a React Native file reference. */
export type UploadFile = Blob | { uri: string; name: string; type: string };

/**
 * Managing one business. Every call is checked by the API against the signed-in user's role in
 * this business (owner, manager, staff); staff only see their assigned locations.
 */
export class BusinessApi {
  constructor(
    private readonly http: Http,
    readonly id: string,
  ) {}

  private p<Extra extends Record<string, string>>(extra?: Extra) {
    return { businessId: this.id, ...extra } as { businessId: string } & Extra;
  }

  get() {
    return this.http.data("GET /businesses/:businessId", { params: this.p() });
  }

  update(input: UpdateBusinessInput) {
    return this.http.data("PATCH /businesses/:businessId", { params: this.p(), body: input });
  }

  readonly members = {
    list: () => this.http.data("GET /businesses/:businessId/members", { params: this.p() }),
    changeRole: (userId: string, role: MemberRole) =>
      this.http.data("PATCH /businesses/:businessId/members/:userId", { params: this.p({ userId }), body: { role } }),
    /** Also how a member leaves (remove yourself). */
    remove: (userId: string) => this.http.none("DELETE /businesses/:businessId/members/:userId", { params: this.p({ userId }) }),
  };

  readonly invitations = {
    list: () => this.http.data("GET /businesses/:businessId/invitations", { params: this.p() }),
    send: (input: InviteInput) => this.http.data("POST /businesses/:businessId/invitations", { params: this.p(), body: input }),
    revoke: (invitationId: string) =>
      this.http.none("DELETE /businesses/:businessId/invitations/:invitationId", { params: this.p({ invitationId }) }),
  };

  auditLog(query?: PageQuery) {
    return this.http.page("GET /businesses/:businessId/audit-log", { params: this.p(), query });
  }

  // ─────────────── Catalog ───────────────

  readonly categories = {
    list: () => this.http.data("GET /businesses/:businessId/categories", { params: this.p() }),
    create: (input: CreateCategoryInput) => this.http.data("POST /businesses/:businessId/categories", { params: this.p(), body: input }),
    update: (categoryId: string, input: UpdateCategoryInput) =>
      this.http.data("PATCH /businesses/:businessId/categories/:categoryId", { params: this.p({ categoryId }), body: input }),
    delete: (categoryId: string) =>
      this.http.none("DELETE /businesses/:businessId/categories/:categoryId", { params: this.p({ categoryId }) }),
  };

  readonly products = {
    list: (query?: ProductsQuery) => this.http.page("GET /businesses/:businessId/products", { params: this.p(), query }),
    get: (productId: string) => this.http.data("GET /businesses/:businessId/products/:productId", { params: this.p({ productId }) }),
    create: (input: CreateProductInput) => this.http.data("POST /businesses/:businessId/products", { params: this.p(), body: input }),
    update: (productId: string, input: UpdateProductInput) =>
      this.http.data("PATCH /businesses/:businessId/products/:productId", { params: this.p({ productId }), body: input }),
    delete: (productId: string) => this.http.none("DELETE /businesses/:businessId/products/:productId", { params: this.p({ productId }) }),
    /** The full, ordered image list (uploads from `uploadImage`). */
    setImages: (productId: string, images: ProductImagesInput) =>
      this.http.data("PUT /businesses/:businessId/products/:productId/images", { params: this.p({ productId }), body: { images } }),
    addVariant: (productId: string, input: CreateVariantInput) =>
      this.http.data("POST /businesses/:businessId/products/:productId/variants", { params: this.p({ productId }), body: input }),
    updateVariant: (productId: string, variantId: string, input: UpdateVariantInput) =>
      this.http.data("PATCH /businesses/:businessId/products/:productId/variants/:variantId", {
        params: this.p({ productId, variantId }),
        body: input,
      }),
  };

  /** Spreadsheet round trip: export, edit, import (dry run first to see what would change). */
  readonly catalogCsv = {
    export: () => this.http.file("GET /businesses/:businessId/catalog/export.csv", { params: this.p() }),
    import: (csv: string, query?: CatalogImportQuery) =>
      this.http.data("POST /businesses/:businessId/catalog/import", { params: this.p(), csv, query }),
  };

  /** The vehicle finder's data, as a spreadsheet. An import replaces the whole list. */
  readonly fitments = {
    export: () => this.http.file("GET /businesses/:businessId/fitments/export.csv", { params: this.p() }),
    import: (csv: string, query?: CatalogImportQuery) =>
      this.http.data("POST /businesses/:businessId/fitments/import", { params: this.p(), csv, query }),
  };

  readonly uploads = {
    request: (input: UploadRequestInput) => this.http.data("POST /businesses/:businessId/uploads", { params: this.p(), body: input }),
    complete: (uploadId: string) =>
      this.http.data("POST /businesses/:businessId/uploads/:uploadId/complete", { params: this.p({ uploadId }) }),
  };

  /**
   * Uploads an image straight to the media provider (it never passes through the API), then has
   * the API verify it. Use the returned upload in `products.setImages`.
   */
  async uploadImage(file: UploadFile, contentType: string, fetchFn: typeof fetch = fetch): Promise<UploadedImage> {
    const { upload, instructions } = await this.uploads.request({ purpose: "PRODUCT_IMAGE", contentType });
    let response: Response;
    if (instructions.method === "POST") {
      const form = new FormData();
      for (const [name, value] of Object.entries(instructions.fields)) form.append(name, value);
      form.append(instructions.fileField, file as Blob); // React Native accepts { uri, name, type } here
      response = await fetchFn(instructions.url, { method: "POST", body: form });
    } else {
      const body = file instanceof Blob ? file : await (await fetchFn(file.uri)).blob();
      response = await fetchFn(instructions.url, { method: "PUT", headers: instructions.headers, body });
    }
    if (!response.ok) throw new Error(`The media provider refused the upload (HTTP ${response.status})`);
    return this.uploads.complete(upload.id);
  }

  // ─────────────── Prices, customers, growth ───────────────

  readonly priceLists = {
    list: () => this.http.data("GET /businesses/:businessId/price-lists", { params: this.p() }),
    get: (priceListId: string) => this.http.data("GET /businesses/:businessId/price-lists/:priceListId", { params: this.p({ priceListId }) }),
    create: (input: CreatePriceListInput) => this.http.data("POST /businesses/:businessId/price-lists", { params: this.p(), body: input }),
    update: (priceListId: string, input: UpdatePriceListInput) =>
      this.http.data("PATCH /businesses/:businessId/price-lists/:priceListId", { params: this.p({ priceListId }), body: input }),
    /** Quantity breaks for one variant; an empty list removes the variant from the price list. */
    setTiers: (priceListId: string, variantId: string, tiers: PriceTiersInput) =>
      this.http.data("PUT /businesses/:businessId/price-lists/:priceListId/variants/:variantId", {
        params: this.p({ priceListId, variantId }),
        body: { tiers },
      }),
  };

  /** Trade customers and the price list each one buys at. */
  readonly customers = {
    list: (query?: CustomersQuery) => this.http.page("GET /businesses/:businessId/customers", { params: this.p(), query }),
    add: (input: AddCustomerInput) => this.http.data("POST /businesses/:businessId/customers", { params: this.p(), body: input }),
    update: (customerId: string, input: UpdateCustomerInput) =>
      this.http.data("PATCH /businesses/:businessId/customers/:customerId", { params: this.p({ customerId }), body: input }),
    remove: (customerId: string) => this.http.none("DELETE /businesses/:businessId/customers/:customerId", { params: this.p({ customerId }) }),
  };

  readonly tradeApplications = {
    list: (query?: TradeApplicationsQuery) =>
      this.http.page("GET /businesses/:businessId/trade-applications", { params: this.p(), query }),
    approve: (applicationId: string, input: ApproveApplicationInput) =>
      this.http.data("POST /businesses/:businessId/trade-applications/:applicationId/approve", {
        params: this.p({ applicationId }),
        body: input,
      }),
    reject: (applicationId: string, reason: string) =>
      this.http.data("POST /businesses/:businessId/trade-applications/:applicationId/reject", {
        params: this.p({ applicationId }),
        body: { reason },
      }),
  };

  readonly promotions = {
    list: () => this.http.data("GET /businesses/:businessId/promotions", { params: this.p() }),
    create: (input: CreatePromotionInput) => this.http.data("POST /businesses/:businessId/promotions", { params: this.p(), body: input }),
    update: (promotionId: string, input: UpdatePromotionInput) =>
      this.http.data("PATCH /businesses/:businessId/promotions/:promotionId", { params: this.p({ promotionId }), body: input }),
  };

  readonly referrals = {
    list: () => this.http.data("GET /businesses/:businessId/referrals", { params: this.p() }),
    create: (input: CreateReferralInput) => this.http.data("POST /businesses/:businessId/referrals", { params: this.p(), body: input }),
    update: (referralId: string, input: UpdateReferralInput) =>
      this.http.data("PATCH /businesses/:businessId/referrals/:referralId", { params: this.p({ referralId }), body: input }),
    entries: (referralId: string, query?: PageQuery) =>
      this.http.page("GET /businesses/:businessId/referrals/:referralId/entries", { params: this.p({ referralId }), query }),
    /** Records commission paid out to the code's owner. */
    payout: (referralId: string, input: PayoutInput) =>
      this.http.data("POST /businesses/:businessId/referrals/:referralId/payouts", { params: this.p({ referralId }), body: input }),
  };

  // ─────────────── Locations and stock ───────────────

  readonly locations = {
    list: () => this.http.data("GET /businesses/:businessId/locations", { params: this.p() }),
    get: (locationId: string) => this.http.data("GET /businesses/:businessId/locations/:locationId", { params: this.p({ locationId }) }),
    create: (input: CreateLocationInput) => this.http.data("POST /businesses/:businessId/locations", { params: this.p(), body: input }),
    update: (locationId: string, input: UpdateLocationInput) =>
      this.http.data("PATCH /businesses/:businessId/locations/:locationId", { params: this.p({ locationId }), body: input }),
    members: (locationId: string) =>
      this.http.data("GET /businesses/:businessId/locations/:locationId/members", { params: this.p({ locationId }) }),
    /** Replaces the staff assigned to the location. */
    setMembers: (locationId: string, userIds: string[]) =>
      this.http.data("PUT /businesses/:businessId/locations/:locationId/members", { params: this.p({ locationId }), body: { userIds } }),
  };

  readonly stock = {
    atLocation: (locationId: string, query?: StockQuery) =>
      this.http.page("GET /businesses/:businessId/locations/:locationId/stock", { params: this.p({ locationId }), query }),
    /** Where a variant is in stock, across the locations the user can see. */
    ofVariant: (variantId: string) =>
      this.http.data("GET /businesses/:businessId/inventory/variants/:variantId", { params: this.p({ variantId }) }),
    receive: (locationId: string, input: ReceiveStockInput) =>
      this.http.none("POST /businesses/:businessId/locations/:locationId/stock/receipts", { params: this.p({ locationId }), body: input }),
    adjust: (locationId: string, input: AdjustStockInput) =>
      this.http.none("POST /businesses/:businessId/locations/:locationId/stock/adjustments", { params: this.p({ locationId }), body: input }),
    movements: (query?: StockMovementsQuery) => this.http.page("GET /businesses/:businessId/stock-movements", { params: this.p(), query }),
  };

  readonly transfers = {
    list: (query?: TransfersQuery) => this.http.page("GET /businesses/:businessId/transfers", { params: this.p(), query }),
    get: (transferId: string) => this.http.data("GET /businesses/:businessId/transfers/:transferId", { params: this.p({ transferId }) }),
    create: (input: CreateTransferInput) => this.http.data("POST /businesses/:businessId/transfers", { params: this.p(), body: input }),
    receive: (transferId: string) =>
      this.http.data("POST /businesses/:businessId/transfers/:transferId/receive", { params: this.p({ transferId }) }),
    cancel: (transferId: string) =>
      this.http.data("POST /businesses/:businessId/transfers/:transferId/cancel", { params: this.p({ transferId }) }),
  };

  // ─────────────── Orders and invoices ───────────────

  readonly orders = {
    list: (query?: BusinessOrdersQuery) => this.http.page("GET /businesses/:businessId/orders", { params: this.p(), query }),
    get: (orderId: string) => this.http.data("GET /businesses/:businessId/orders/:orderId", { params: this.p({ orderId }) }),
    confirm: (orderId: string, note?: string) =>
      this.http.data("POST /businesses/:businessId/orders/:orderId/confirm", { params: this.p({ orderId }), body: { note } }),
    markReady: (orderId: string, note?: string) =>
      this.http.data("POST /businesses/:businessId/orders/:orderId/ready", { params: this.p({ orderId }), body: { note } }),
    dispatch: (orderId: string, note?: string) =>
      this.http.data("POST /businesses/:businessId/orders/:orderId/dispatch", { params: this.p({ orderId }), body: { note } }),
    complete: (orderId: string, note?: string) =>
      this.http.data("POST /businesses/:businessId/orders/:orderId/complete", { params: this.p({ orderId }), body: { note } }),
    /** The customer sees the reason. */
    cancel: (orderId: string, reason: string) =>
      this.http.data("POST /businesses/:businessId/orders/:orderId/cancel", { params: this.p({ orderId }), body: { reason } }),
    /** This location cannot serve a delivery order: it moves to the next nearest location. */
    reject: (orderId: string, reason: string) =>
      this.http.none("POST /businesses/:businessId/orders/:orderId/reject", { params: this.p({ orderId }), body: { reason } }),
    /** Managers: hand the order to a specific location. */
    reassign: (orderId: string, locationId: string) =>
      this.http.data("POST /businesses/:businessId/orders/:orderId/reassign", { params: this.p({ orderId }), body: { locationId } }),
    /**
     * Change quantities of an open order (0 removes a line): before preparation it may grow if stock
     * allows, afterwards only shrink. Totals, stock and the history follow; the customer is told why.
     */
    amend: (orderId: string, input: AmendOrderInput) =>
      this.http.data("POST /businesses/:businessId/orders/:orderId/amend", { params: this.p({ orderId }), body: input }),
    /** Goods returned after a completed order: issues a credit note (managers). */
    returnGoods: (orderId: string, input: ReturnInput) =>
      this.http.data("POST /businesses/:businessId/orders/:orderId/returns", { params: this.p({ orderId }), body: input }),
  };

  readonly invoices = {
    list: (query?: PageQuery) => this.http.page("GET /businesses/:businessId/invoices", { params: this.p(), query }),
    get: (invoiceId: string) => this.http.data("GET /businesses/:businessId/invoices/:invoiceId", { params: this.p({ invoiceId }) }),
    pdf: (invoiceId: string) => this.http.file("GET /businesses/:businessId/invoices/:invoiceId/pdf", { params: this.p({ invoiceId }) }),
  };

  readonly creditNotes = {
    list: (query?: PageQuery) => this.http.page("GET /businesses/:businessId/credit-notes", { params: this.p(), query }),
    pdf: (creditNoteId: string) =>
      this.http.file("GET /businesses/:businessId/credit-notes/:creditNoteId/pdf", { params: this.p({ creditNoteId }) }),
  };

  readonly reports = {
    /** Sales from invoices, refunds from credit notes, by day in the business's time zone (managers). */
    sales: (query?: SalesQuery) => this.http.data("GET /businesses/:businessId/reports/sales", { params: this.p(), query }),
    /** Items at or below their reorder level, in the locations the user can see. */
    lowStock: (locationId?: string) =>
      this.http.data("GET /businesses/:businessId/reports/low-stock", { params: this.p(), query: locationId ? { locationId } : undefined }),
  };
}
