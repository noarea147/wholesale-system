-- Emails and notifications in each recipient's language.
ALTER TABLE "users" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'fr';
ALTER TABLE "users" ADD CONSTRAINT "users_locale_check" CHECK ("locale" IN ('fr', 'en'));

-- A guest has no account: the order remembers the language it was placed in.
ALTER TABLE "orders" ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'fr';
ALTER TABLE "orders" ADD CONSTRAINT "orders_locale_check" CHECK ("locale" IN ('fr', 'en'));
