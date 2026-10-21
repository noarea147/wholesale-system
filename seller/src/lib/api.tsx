import { createClient, type Client, type TokenStore, type User } from "@commerce/sdk";
import * as SecureStore from "expo-secure-store";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { getLocale } from "./i18n";
import { API_URL } from "./config";

/** The refresh token lives in the Keychain (iOS) / Keystore (Android), never in plain storage. */
const REFRESH_KEY = "refresh-token";
const secureStore: TokenStore = {
  get: () => SecureStore.getItemAsync(REFRESH_KEY),
  set: async (token) => {
    if (token) await SecureStore.setItemAsync(REFRESH_KEY, token);
    else await SecureStore.deleteItemAsync(REFRESH_KEY);
  },
};

interface Session {
  status: "loading" | "signedIn" | "signedOut";
  user: User | null;
}

const ApiContext = createContext<Client | null>(null);
const SessionContext = createContext<Session>({ status: "loading", user: null });

export function ApiProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() =>
    createClient({ baseUrl: API_URL, platform: "mobile", tokenStore: secureStore, headers: { "Accept-Language": getLocale() } }),
  );
  const [session, setSession] = useState<Session>({ status: "loading", user: null });

  const loadProfile = useCallback(async () => {
    try {
      let user = await client.me.profile();
      // Notifications reach this phone in the phone's language.
      if (user.locale !== getLocale()) user = await client.me.updateProfile({ locale: getLocale() }).catch(() => user);
      setSession({ status: "signedIn", user });
    } catch {
      if (!client.session.signedIn) setSession({ status: "signedOut", user: null });
    }
  }, [client]);

  useEffect(() => {
    const off = client.session.onChange((state) => (state === "signedIn" ? void loadProfile() : setSession({ status: "signedOut", user: null })));
    client.session
      .restore()
      .then((ok) => !ok && setSession({ status: "signedOut", user: null }))
      .catch(() => setSession({ status: "signedOut", user: null }));
    return off;
  }, [client, loadProfile]);

  const value = useMemo(() => session, [session]);
  return (
    <ApiContext value={client}>
      <SessionContext value={value}>{children}</SessionContext>
    </ApiContext>
  );
}

export function useApi(): Client {
  const client = use(ApiContext);
  if (!client) throw new Error("useApi outside ApiProvider");
  return client;
}

export function useSession(): Session {
  return use(SessionContext);
}
