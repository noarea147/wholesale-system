/**
 * Server-side settings, read at request time (one image serves every environment).
 *   API_URL               how this server reaches the API (internal network), e.g. http://api:4100
 *   PUBLIC_API_URL        how browsers reach the API, e.g. https://api.example.com (default: API_URL)
 *   PLATFORM_NAME         shown in titles and the footer
 *   MEDIA_UPLOAD_ORIGINS  where browsers upload images directly (CSP), e.g. https://api.cloudinary.com
 *   TIME_ZONE             for dates rendered on the server (default Africa/Tunis)
 *   OPERATOR_NAME         the company running the platform (legal pages)
 *   CONTACT_EMAIL         where people write about their data or the service (legal pages, footer)
 *   SITE_URL              this web app's public address, for sitemaps and links, e.g. https://souk.tn
 *   SENTRY_DSN            optional: report errors (browser and server) to Sentry
 *   SENTRY_ENVIRONMENT    e.g. production, staging (default production)
 */
export function serverConfig() {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) throw new Error("API_URL is not set");
  return {
    apiUrl,
    publicApiUrl: process.env.PUBLIC_API_URL || apiUrl,
    platformName: process.env.PLATFORM_NAME || "Commerce",
    mediaUploadOrigins: (process.env.MEDIA_UPLOAD_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
    timeZone: process.env.TIME_ZONE || "Africa/Tunis",
    operatorName: process.env.OPERATOR_NAME || process.env.PLATFORM_NAME || "Commerce",
    contactEmail: process.env.CONTACT_EMAIL || "contact@example.com",
    sentryDsn: process.env.SENTRY_DSN || "",
    sentryEnvironment: process.env.SENTRY_ENVIRONMENT || "production",
    siteUrl: (process.env.SITE_URL || "http://localhost:3100").replace(/\/+$/, ""),
  };
}
