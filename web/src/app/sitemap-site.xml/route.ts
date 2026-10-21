import { serverConfig } from "@/lib/config.server";
import { urlSet, xmlResponse } from "@/lib/seo/sitemap";

/** Read at request time: one build serves every environment (SITE_URL differs). */
export const dynamic = "force-dynamic";

/** The platform's own public pages. */
export function GET() {
  const { siteUrl } = serverConfig();
  return xmlResponse(urlSet(["/", "/shops", "/legal/terms", "/legal/privacy"].map((path) => `${siteUrl}${path === "/" ? "" : path}`)));
}
