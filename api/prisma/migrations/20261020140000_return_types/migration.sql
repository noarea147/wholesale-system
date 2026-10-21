-- New values first, on their own: PostgreSQL cannot use an enum value in the transaction that adds it.
ALTER TYPE "StockMovementType" ADD VALUE 'CUSTOMER_RETURN';
ALTER TYPE "CommissionEntryType" ADD VALUE 'REVERSAL';
