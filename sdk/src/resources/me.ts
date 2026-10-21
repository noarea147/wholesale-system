import type { NotificationsQuery, PageQuery, PushDeviceInput, SaveAddressInput, UpdateAddressInput, UpdateProfileInput } from "../contracts";
import type { Http } from "../http";

/** The signed-in user: profile, own orders, notifications, referral earnings, trade applications. */
export class MeApi {
  constructor(private readonly http: Http) {}

  profile() {
    return this.http.data("GET /users/me");
  }

  updateProfile(input: UpdateProfileInput) {
    return this.http.data("PATCH /users/me", { body: input });
  }

  /** Permanently anonymises the account (orders stay for the shops' records). Signs out. */
  async deleteAccount(password: string): Promise<void> {
    await this.http.none("DELETE /users/me", { body: { password } });
    await this.http.session.end();
  }

  readonly orders = {
    list: (query?: PageQuery) => this.http.page("GET /me/orders", { query }),
    get: (orderId: string) => this.http.data("GET /me/orders/:orderId", { params: { orderId } }),
    cancel: (orderId: string, reason?: string) =>
      this.http.data("POST /me/orders/:orderId/cancel", { params: { orderId }, body: { reason } }),
    invoicePdf: (orderId: string) => this.http.file("GET /me/orders/:orderId/invoice.pdf", { params: { orderId } }),
    creditNotePdf: (orderId: string, creditNoteId: string) =>
      this.http.file("GET /me/orders/:orderId/credit-notes/:creditNoteId/pdf", { params: { orderId, creditNoteId } }),
  };

  /** Saved delivery addresses (the default one first), offered at checkout. */
  readonly addresses = {
    list: () => this.http.data("GET /me/addresses"),
    add: (input: SaveAddressInput) => this.http.data("POST /me/addresses", { body: input }),
    update: (addressId: string, input: UpdateAddressInput) => this.http.data("PATCH /me/addresses/:addressId", { params: { addressId }, body: input }),
    remove: (addressId: string) => this.http.none("DELETE /me/addresses/:addressId", { params: { addressId } }),
  };

  readonly notifications = {
    /** Newest first, with the unread count. */
    list: (query?: NotificationsQuery) => this.http.page("GET /me/notifications", { query }),
    markRead: (notificationId: string) =>
      this.http.none("POST /me/notifications/:notificationId/read", { params: { notificationId } }),
    markAllRead: () => this.http.none("POST /me/notifications/read-all"),
  };

  /** Expo push tokens of this user's phones. */
  readonly pushDevices = {
    register: (device: PushDeviceInput) => this.http.none("POST /me/push-devices", { body: device }),
    remove: (token: string) => this.http.none("DELETE /me/push-devices", { body: { token } }),
  };

  /** Referral codes the user owns and the commission they earned. */
  readonly referrals = {
    list: () => this.http.data("GET /me/referrals"),
    entries: (referralId: string, query?: PageQuery) =>
      this.http.page("GET /me/referrals/:referralId/entries", { params: { referralId }, query }),
  };

  readonly tradeApplications = {
    list: () => this.http.data("GET /me/trade-applications"),
    withdraw: (applicationId: string) =>
      this.http.none("POST /me/trade-applications/:applicationId/withdraw", { params: { applicationId } }),
  };
}

/** Joining a business from an emailed invitation. */
export class InvitationsApi {
  constructor(private readonly http: Http) {}

  /** Public: what the invitation is for, shown before signing in. */
  preview(token: string) {
    return this.http.data("GET /invitations/preview", { query: { token }, auth: "none" });
  }

  /** The signed-in user must own the invited email address. */
  accept(token: string) {
    return this.http.data("POST /invitations/accept", { body: { token } });
  }
}
