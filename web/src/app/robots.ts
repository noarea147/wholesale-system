import type { MetadataRoute } from "next";
import { serverConfig } from "@/lib/config.server";

/** Read at request time: one build serves every environment (SITE_URL differs). */
export const dynamic = "force-dynamic";

/** Shops and products are public; accounts, dashboards and one-time links are not for search engines. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/shops/"],
      disallow: ["/account", "/dashboard", "/admin", "/login", "/register", "/verify-email", "/reset-password", "/confirm-email-change", "/invitations", "/shops/*/cart", "/shops/*/checkout", "/shops/*/orders"],
    },
    sitemap: `${serverConfig().siteUrl}/sitemap.xml`,
  };
}
