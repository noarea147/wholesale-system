import { createClient } from "@commerce/sdk";
import { getLocale } from "next-intl/server";
import { serverConfig } from "../config.server";
import { languageOf } from "@/i18n/locales";

/** For server components: public calls only (sessions live in the browser). One client per request. */
export async function serverApi() {
  return createClient({ baseUrl: serverConfig().apiUrl, headers: { "Accept-Language": languageOf(await getLocale()) } });
}
