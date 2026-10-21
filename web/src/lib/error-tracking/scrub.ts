/**
 * Order links, password resets and invitations carry tokens in the URL: they must never reach the
 * error tracker. Applied to every URL, message and breadcrumb before an event leaves.
 */
const SECRET_IN_TEXT = /([?&#](?:token|access_token|refresh_token|signature|api_key)=)[^&\s"#]+/gi;

export function scrubText(text: string): string {
  return text.replace(SECRET_IN_TEXT, "$1[redacted]");
}

interface ScrubbableEvent {
  request?: { url?: string; query_string?: unknown; cookies?: unknown; data?: unknown; headers?: Record<string, string> };
  message?: string;
  exception?: { values?: { value?: string }[] };
  breadcrumbs?: { message?: string; data?: Record<string, unknown> }[];
}

export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.headers;
    if (event.request.url) event.request.url = scrubText(event.request.url);
    if (typeof event.request.query_string === "string") event.request.query_string = scrubText(event.request.query_string);
  }
  if (event.message) event.message = scrubText(event.message);
  for (const exception of event.exception?.values ?? []) if (exception.value) exception.value = scrubText(exception.value);
  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.message) crumb.message = scrubText(crumb.message);
    for (const [key, value] of Object.entries(crumb.data ?? {})) if (typeof value === "string") crumb.data![key] = scrubText(value);
  }
  return event;
}
