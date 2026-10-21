import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/components/site/legal-page";

export async function generateMetadata() {
  return { title: (await getTranslations("legal.privacy"))("short") };
}

export default function PrivacyPage() {
  return <LegalPage page="privacy" />;
}
