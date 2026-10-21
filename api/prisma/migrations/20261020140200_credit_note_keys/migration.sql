-- Same keys, with the ON UPDATE rule the rest of the schema uses.
ALTER TABLE "credit_notes" DROP CONSTRAINT "credit_notes_order_fkey";
ALTER TABLE "credit_notes" DROP CONSTRAINT "credit_notes_location_fkey";
ALTER TABLE "credit_notes" DROP CONSTRAINT "credit_notes_invoice_fkey";
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_order_fkey" FOREIGN KEY ("business_id", "order_id") REFERENCES "orders"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_location_fkey" FOREIGN KEY ("business_id", "restock_location_id") REFERENCES "locations"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoice_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
