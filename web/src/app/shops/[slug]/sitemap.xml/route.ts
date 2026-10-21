import { isApiError } from "@commerce/sdk";
import { serverApi } from "@/lib/api/server";
import { serverConfig } from "@/lib/config.server";
import { collect, urlSet, xmlResponse } from "@/lib/seo/sitemap";

/** Read at request time: one build serves every environment (SITE_URL differs). */
export const dynamic = "force-dynamic";

/** One shop: its home, contact page and every published product. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { siteUrl } = serverConfig();
  const shop = (await serverApi()).shop(slug);
  try {
    const products = await collect((cursor) => shop.products({ cursor, limit: 100 }));
    const base = `${siteUrl}/shops/${encodeURIComponent(slug)}`;
    return xmlResponse(urlSet([base, `${base}/contact`, ...products.map((product) => `${base}/products/${encodeURIComponent(product.slug)}`)]));
  } catch (error) {
    if (isApiError(error) && error.status === 404) return new Response("Not found", { status: 404 });
    throw error;
  }
}
