-- Arabic for emails and notifications. Documents (businesses.locale) stay French or English.
ALTER TABLE "users" DROP CONSTRAINT "users_locale_check";
ALTER TABLE "users" ADD CONSTRAINT "users_locale_check" CHECK ("locale" IN ('fr', 'en', 'ar'));
ALTER TABLE "orders" DROP CONSTRAINT "orders_locale_check";
ALTER TABLE "orders" ADD CONSTRAINT "orders_locale_check" CHECK ("locale" IN ('fr', 'en', 'ar'));
