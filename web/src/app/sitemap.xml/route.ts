import { serverApi } from "@/lib/api/server";
import { serverConfig } from "@/lib/config.server";
import { collect, sitemapIndex, xmlResponse } from "@/lib/seo/sitemap";

/** Read at request time: one build serves every environment (SITE_URL differs). */
export const dynamic = "force-dynamic";

/** The sitemap index: the platform's pages, then one sitemap per active shop. */
export async function GET() {
  const { siteUrl } = serverConfig();
  const api = await serverApi();
  const shops = await collect((cursor) => api.shops({ cursor, limit: 100 }));
  return xmlResponse(sitemapIndex([`${siteUrl}/sitemap-site.xml`, ...shops.map((shop) => `${siteUrl}/shops/${encodeURIComponent(shop.slug)}/sitemap.xml`)]));
}
