-- Invoices and credit notes are printed in the business's language.
ALTER TABLE "businesses" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'fr';
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_locale_check" CHECK ("locale" IN ('fr', 'en'));
