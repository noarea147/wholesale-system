import { getTranslations } from "next-intl/server";
import { LegalPage } from "@/components/site/legal-page";

export async function generateMetadata() {
  return { title: (await getTranslations("legal.terms"))("short") };
}

export default function TermsPage() {
  return <LegalPage page="terms" />;
}
