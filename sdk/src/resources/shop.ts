import type { CheckoutInput, ContactInput, QuoteInput, ShopProductsQuery, TradeApplicationInput, VehiclesQuery } from "../contracts";
import type { Http } from "../http";

/**
 * A public shop. Prices depend on who is asking (trade customers see their price list), so
 * catalogue and checkout calls send the token when someone is signed in.
 */
export class ShopApi {
  constructor(
    private readonly http: Http,
    readonly slug: string,
  ) {}

  private get params() {
    return { shopSlug: this.slug };
  }

  /** Name, currency and checkout settings (delivery, pickup, fees). */
  info() {
    return this.http.data("GET /shops/:shopSlug", { params: this.params, auth: "none" });
  }

  categories() {
    return this.http.data("GET /shops/:shopSlug/categories", { params: this.params, auth: "none" });
  }

  pickupLocations() {
    return this.http.data("GET /shops/:shopSlug/pickup-locations", { params: this.params, auth: "none" });
  }

  /**
   * The vehicle finder's picker: every make, then the chosen make's models, then that model's
   * engines. List what fits with `products({ make, model, engine?, year? })`.
   */
  vehicles(query?: VehiclesQuery) {
    return this.http.data("GET /shops/:shopSlug/vehicles", { params: this.params, query, auth: "none" });
  }

  /** `pricing` says whether the prices are retail or the viewer's trade prices. */
  products(query?: ShopProductsQuery) {
    return this.http.page("GET /shops/:shopSlug/products", { params: this.params, query, auth: "optional" });
  }

  async product(productSlug: string) {
    const { data, meta } = await this.http.dataWithMeta("GET /shops/:shopSlug/products/:productSlug", {
      params: { ...this.params, productSlug },
      auth: "optional",
    });
    return { product: data, pricing: meta.pricing };
  }

  /** Prices a basket without ordering: totals, delivery fee, discounts, stock problems. */
  quote(input: QuoteInput) {
    return this.http.data("POST /shops/:shopSlug/checkout/quote", { params: this.params, body: input, auth: "optional" });
  }

  /**
   * Places the order (cash on delivery / pay at pickup).
   * `idempotencyKey`: create one per checkout attempt and reuse it when retrying, so a retry after
   * a lost response returns the same order instead of placing a second one.
   * Keep `accessToken` with the order: a guest needs it to open the order later.
   */
  checkout(input: CheckoutInput, idempotencyKey: string) {
    return this.http.data("POST /shops/:shopSlug/checkout", {
      params: this.params,
      body: input,
      headers: { "Idempotency-Key": idempotencyKey },
      auth: "optional",
    });
  }

  /** An order opened with its access token (guests, or links in emails). */
  order(orderId: string, accessToken: string) {
    const params = { ...this.params, orderId };
    const headers = { "X-Order-Token": accessToken };
    return {
      get: () => this.http.data("GET /shops/:shopSlug/orders/:orderId", { params, headers, auth: "none" }),
      cancel: (reason?: string) =>
        this.http.data("POST /shops/:shopSlug/orders/:orderId/cancel", { params, headers, body: { reason }, auth: "none" }),
      invoicePdf: () => this.http.file("GET /shops/:shopSlug/orders/:orderId/invoice.pdf", { params, headers, auth: "none" }),
      /** For a plain download link. The token is in the URL: never log or share it. */
      invoiceUrl: () =>
        `${this.http.url("GET /shops/:shopSlug/orders/:orderId/invoice.pdf", { params, headers })}?token=${encodeURIComponent(accessToken)}`,
      creditNotePdf: (creditNoteId: string) =>
        this.http.file("GET /shops/:shopSlug/orders/:orderId/credit-notes/:creditNoteId/pdf", { params: { ...params, creditNoteId }, headers, auth: "none" }),
      /** For a plain download link. The token is in the URL: never log or share it. */
      creditNoteUrl: (creditNoteId: string) =>
        `${this.http.url("GET /shops/:shopSlug/orders/:orderId/credit-notes/:creditNoteId/pdf", { params: { ...params, creditNoteId }, headers })}?token=${encodeURIComponent(accessToken)}`,
    };
  }

  /** A message to the shop's owners and managers; their reply goes to the email given. */
  contact(input: ContactInput) {
    return this.http.data("POST /shops/:shopSlug/contact", { params: this.params, body: input, auth: "none" });
  }

  /** Ask for a trade (wholesale) account with this shop. */
  applyForTrade(input: TradeApplicationInput) {
    return this.http.data("POST /shops/:shopSlug/trade-applications", { params: this.params, body: input });
  }
}
