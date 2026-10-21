/** The API answered with an error. `code` is stable (e.g. "OUT_OF_STOCK"); show `message` or map the code. */
export class ApiError extends Error {
  override readonly name = "ApiError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Field errors for VALIDATION_ERROR, affected lines for OUT_OF_STOCK, … */
    readonly details?: unknown,
    /** Quote it when reporting a problem: it finds the request in the server logs. */
    readonly requestId?: string,
  ) {
    super(message);
  }
}

/** The request never got an answer (offline, DNS, timeout). Safe to retry idempotent calls. */
export class NetworkError extends Error {
  override readonly name = "NetworkError";

  constructor(cause: unknown) {
    super("Could not reach the server", { cause });
  }
}

export function isApiError(error: unknown, code?: string): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

/** Builds an ApiError from a non-2xx response (JSON error body when there is one). */
export async function readApiError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string; details?: unknown; requestId?: string };
  } | null;
  const error = body?.error;
  return new ApiError(
    response.status,
    error?.code ?? `HTTP_${response.status}`,
    error?.message ?? (response.statusText || "Request failed"),
    error?.details,
    error?.requestId ?? response.headers.get("x-request-id") ?? undefined,
  );
}
