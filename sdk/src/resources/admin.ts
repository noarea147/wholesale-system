import type {
  AdminAuditQuery,
  AdminBusinessesQuery,
  AdminEmailsQuery,
  AdminOrdersQuery,
  AdminUsersQuery,
  BusinessStatusInput,
  PlatformRoleInput,
  UserStatusInput,
} from "../contracts";
import type { Http } from "../http";

/**
 * Platform administrators only. Every change takes a reason and is audited. Admins also have support
 * access to every business through `client.business(id)` (owner rights, audited in their name).
 */
export class AdminApi {
  constructor(private readonly http: Http) {}

  stats() {
    return this.http.data("GET /admin/stats");
  }

  readonly businesses = {
    list: (query?: AdminBusinessesQuery) => this.http.page("GET /admin/businesses", { query }),
    /** People, stores, figures and order counts. */
    get: (id: string) => this.http.data("GET /admin/businesses/:id", { params: { id } }),
    /** Suspending hides the shop and blocks its management API; the reason is recorded. */
    setStatus: (id: string, input: BusinessStatusInput) => this.http.none("PATCH /admin/businesses/:id/status", { params: { id }, body: input }),
  };

  readonly users = {
    list: (query?: AdminUsersQuery) => this.http.page("GET /admin/users", { query }),
    /** Memberships, order count and active sign-ins. */
    get: (id: string) => this.http.data("GET /admin/users/:id", { params: { id } }),
    setStatus: (id: string, input: UserStatusInput) => this.http.none("PATCH /admin/users/:id/status", { params: { id }, body: input }),
    /** Grants or removes platform admin rights (never your own, never the last admin). */
    setPlatformRole: (id: string, input: PlatformRoleInput) => this.http.none("PATCH /admin/users/:id/platform-role", { params: { id }, body: input }),
    signOutEverywhere: (id: string, reason: string) => this.http.none("POST /admin/users/:id/sign-out", { params: { id }, body: { reason } }),
    verifyEmail: (id: string, reason: string) => this.http.none("POST /admin/users/:id/verify-email", { params: { id }, body: { reason } }),
    /** Emails the user the normal reset link; admins never see or set passwords. */
    sendPasswordReset: (id: string, reason: string) => this.http.none("POST /admin/users/:id/password-reset", { params: { id }, body: { reason } }),
  };

  readonly orders = {
    list: (query?: AdminOrdersQuery) => this.http.page("GET /admin/orders", { query }),
    /** Read-only: the business changes its orders. */
    get: (id: string) => this.http.data("GET /admin/orders/:id", { params: { id } }),
  };

  readonly emails = {
    list: (query?: AdminEmailsQuery) => this.http.page("GET /admin/emails", { query }),
    /** A waiting email goes out at the worker's next tick. */
    retry: (id: string) => this.http.none("POST /admin/emails/:id/retry", { params: { id } }),
  };

  auditLog(query?: AdminAuditQuery) {
    return this.http.page("GET /admin/audit-log", { query });
  }
}
