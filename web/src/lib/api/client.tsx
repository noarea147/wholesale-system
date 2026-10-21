"use client";

import { createClient, type Client, type User } from "@commerce/sdk";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

const ApiContext = createContext<Client | null>(null);
const ApiUrlContext = createContext<string>("");

interface SessionValue {
  status: "loading" | "signedIn" | "signedOut";
  user: User | null;
  /** Re-reads the profile (after editing it, verifying the email…). */
  reload: () => Promise<void>;
}
const SessionContext = createContext<SessionValue | null>(null);

export function ApiProvider({ apiUrl, locale, children }: { apiUrl: string; locale: string; children: ReactNode }) {
  const [client] = useState(() => createClient({ baseUrl: apiUrl, headers: { "Accept-Language": locale } }));
  const [state, setState] = useState<Omit<SessionValue, "reload">>({ status: "loading", user: null });

  const reload = useCallback(async () => {
    try {
      setState({ status: "signedIn", user: await client.me.profile() });
    } catch {
      setState({ status: client.session.signedIn ? "loading" : "signedOut", user: null });
    }
  }, [client]);

  useEffect(() => {
    const off = client.session.onChange((change) => {
      if (change === "signedIn") void reload();
      else setState({ status: "signedOut", user: null });
    });
    // A successful restore fires "signedIn" above, which loads the profile.
    void client.session
      .restore()
      .then((signedIn) => {
        if (!signedIn) setState({ status: "signedOut", user: null });
      })
      .catch(() => setState({ status: "signedOut", user: null })); // offline at start-up: browse as a visitor
    return off;
  }, [client, reload]);

  const session = useMemo(() => ({ ...state, reload }), [state, reload]);
  return (
    <ApiContext value={client}>
      <ApiUrlContext value={apiUrl}>
        <SessionContext value={session}>{children}</SessionContext>
      </ApiUrlContext>
    </ApiContext>
  );
}

export function useApi(): Client {
  const client = use(ApiContext);
  if (!client) throw new Error("useApi outside ApiProvider");
  return client;
}

export function useSession(): SessionValue {
  const session = use(SessionContext);
  if (!session) throw new Error("useSession outside ApiProvider");
  return session;
}

/** The API's public address (for the realtime socket). */
export function useApiUrl(): string {
  return use(ApiUrlContext);
}
