import type { Endpoints } from "./contracts";
import { NetworkError, readApiError } from "./errors";
import { Session, type Platform, type TokenStore } from "./session";

// ─────────────── Typing calls from the contract ───────────────

export type Route = keyof Endpoints;
type Spec<R extends Route> = Endpoints[R];

/** "GET /businesses/:businessId/orders/:orderId" → "businessId" | "orderId" */
type ParamNames<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;

/**
 * "user" (default): the signed-in user's token. "optional": the token when signed in (prices may
 * depend on it). "none": never send one (public pages, login itself).
 */
export type Auth = "user" | "optional" | "none";

/** What a call needs, straight from the contract: required parts are required here too. */
export type Args<R extends Route> = ([ParamNames<R>] extends [never] ? unknown : { params: Record<ParamNames<R>, string> }) &
  (Spec<R> extends { body: infer Body } ? { body: Body } : unknown) &
  (Spec<R> extends { csv: string } ? { csv: string } : unknown) &
  (Spec<R> extends { query: infer Query } ? (Record<string, never> extends Query ? { query?: Query } : { query: Query }) : unknown) &
  (Spec<R> extends { headers: infer Headers } ? { headers: Headers } : unknown) & { auth?: Auth; signal?: AbortSignal };

/** Lets callers leave out the argument object when nothing in it is required. */
type ArgList<R extends Route> = Record<string, never> extends Args<R> ? [args?: Args<R>] : [args: Args<R>];

type RoutesWith<Kind extends string> = { [R in Route]: Spec<R> extends Record<Kind, unknown> ? R : never }[Route];

export type DataOf<R extends Route> = Spec<R> extends { data: infer Data } ? Data : never;
export type PageOf<R extends Route> = Spec<R> extends { page: infer Item; meta: infer Meta } ? { items: Item[] } & Meta : never;
export type MetaOf<R extends Route> = Spec<R> extends { meta: infer Meta } ? Meta : never;

interface LooseArgs {
  params?: Record<string, string>;
  body?: unknown;
  csv?: string;
  query?: object;
  headers?: Record<string, string>;
  auth?: Auth;
  signal?: AbortSignal;
}

// ─────────────── Transport ───────────────

export interface HttpConfig {
  baseUrl: string;
  platform: Platform;
  fetch: typeof fetch;
  /** Sent with every request, e.g. Accept-Language. */
  headers: Record<string, string>;
}

/**
 * The only place that talks to the network: builds the URL from the route, adds the access token,
 * unwraps `{ data, meta }`, turns error responses into ApiError, and renews an expired token once.
 */
export class Http {
  readonly session: Session;

  constructor(
    private readonly config: HttpConfig,
    store: TokenStore | null,
  ) {
    this.session = new Session(config.platform, store, (refreshToken) =>
      this.request("POST /auth/refresh", { body: refreshToken ? { refreshToken } : {} }, null),
    );
  }

  /** `{ data }` responses. */
  async data<R extends RoutesWith<"data">>(route: R, ...[args]: ArgList<R>): Promise<DataOf<R>> {
    const body = (await (await this.send(route, args)).json()) as { data: DataOf<R> };
    return body.data;
  }

  /** `{ data, meta }` for a single item that comes with extra information (e.g. the pricing mode). */
  async dataWithMeta<R extends RoutesWith<"data"> & RoutesWith<"meta">>(
    route: R,
    ...[args]: ArgList<R>
  ): Promise<{ data: DataOf<R>; meta: MetaOf<R> }> {
    return (await (await this.send(route, args)).json()) as { data: DataOf<R>; meta: MetaOf<R> };
  }

  /** Lists: `{ items, nextCursor, … }`. */
  async page<R extends RoutesWith<"page">>(route: R, ...[args]: ArgList<R>): Promise<PageOf<R>> {
    const body = (await (await this.send(route, args)).json()) as { data: unknown[]; meta: object };
    return { ...body.meta, items: body.data } as PageOf<R>;
  }

  /** 202/204 answers. */
  async none<R extends RoutesWith<"empty">>(route: R, ...[args]: ArgList<R>): Promise<void> {
    await this.send(route, args);
  }

  /** Downloads (PDF, CSV). */
  async file<R extends RoutesWith<"file">>(route: R, ...[args]: ArgList<R>): Promise<Blob> {
    return (await this.send(route, args)).blob();
  }

  /** The absolute URL of a GET route, e.g. for a download link. */
  url<R extends Route>(route: R, ...[args]: ArgList<R>): string {
    return this.urlOf(route, args as LooseArgs | undefined);
  }

  private async send(route: Route, args: LooseArgs | undefined): Promise<Response> {
    const auth = args?.auth ?? "user";
    let token = auth === "none" ? null : await this.session.accessToken();
    let response = await this.request(route, args, token);

    // Expired or revoked: authentication runs before any handler, so repeating the call is safe.
    if (response.status === 401 && token) {
      token = await this.session.renewAfterRejection(token);
      if (token) response = await this.request(route, args, token);
    }
    if (!response.ok) throw await readApiError(response);
    return response;
  }

  private async request(route: Route, args: LooseArgs | undefined, token: string | null): Promise<Response> {
    const method = route.slice(0, route.indexOf(" "));
    const headers: Record<string, string> = { ...this.config.headers, ...args?.headers };
    if (this.config.platform === "mobile") headers["X-Client-Type"] = "mobile";
    if (token) headers.Authorization = `Bearer ${token}`;

    let body: string | undefined;
    if (args?.csv !== undefined) {
      headers["Content-Type"] = "text/csv";
      body = args.csv;
    } else if (args?.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(args.body);
    }

    try {
      return await this.config.fetch(this.urlOf(route, args), {
        method,
        headers,
        body,
        signal: args?.signal,
        // Web: lets the browser send and store the refresh cookie (scoped to /auth by the API).
        credentials: this.config.platform === "web" ? "include" : "omit",
      });
    } catch (error) {
      if (args?.signal?.aborted) throw error; // cancelled by the caller, not a network problem
      throw new NetworkError(error);
    }
  }

  private urlOf(route: Route, args: LooseArgs | undefined): string {
    const path = route.slice(route.indexOf(" ") + 1).replace(/:(\w+)/g, (_, name: string) => {
      const value = args?.params?.[name];
      if (!value) throw new Error(`Missing path parameter "${name}" for ${route}`);
      return encodeURIComponent(value);
    });
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(args?.query ?? {})) {
      if (value !== undefined && value !== null) search.set(key, String(value));
    }
    const query = search.toString();
    return `${this.config.baseUrl.replace(/\/$/, "")}${path}${query ? `?${query}` : ""}`;
  }
}
