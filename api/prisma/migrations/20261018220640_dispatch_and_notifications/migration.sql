-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('ORDER_ASSIGNED', 'ORDER_REROUTED', 'ORDER_ESCALATED', 'ORDER_STATUS_CHANGED');

-- CreateEnum
CREATE TYPE "PushStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "order_confirmation_minutes" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'UTC';

-- AlterTable
ALTER TABLE "locations" ADD COLUMN     "delivery_radius_km" DOUBLE PRECISION,
ADD COLUMN     "opening_hours" JSONB;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "confirm_deadline" TIMESTAMP(3),
ADD COLUMN     "escalated_at" TIMESTAMP(3),
ADD COLUMN     "reroute_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tried_location_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "business_id" UUID,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "read_at" TIMESTAMP(3),
    "push_status" "PushStatus" NOT NULL DEFAULT 'PENDING',
    "push_attempts" INTEGER NOT NULL DEFAULT 0,
    "next_push_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_devices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_push_status_next_push_at_idx" ON "notifications"("push_status", "next_push_at");

-- CreateIndex
CREATE UNIQUE INDEX "push_devices_token_key" ON "push_devices"("token");

-- CreateIndex
CREATE INDEX "push_devices_user_id_idx" ON "push_devices"("user_id");

-- CreateIndex
CREATE INDEX "orders_status_confirm_deadline_idx" ON "orders"("status", "confirm_deadline");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "businesses" ADD CONSTRAINT "businesses_confirmation_minutes_range" CHECK ("order_confirmation_minutes" BETWEEN 1 AND 240);
ALTER TABLE "locations" ADD CONSTRAINT "locations_delivery_radius_positive" CHECK ("delivery_radius_km" IS NULL OR "delivery_radius_km" > 0);
ALTER TABLE "orders" ADD CONSTRAINT "orders_reroute_count_non_negative" CHECK ("reroute_count" >= 0);

-- Wake the API's realtime gateway when a notification commits (NOTIFY is delivered on commit only).
CREATE FUNCTION "notifications_announce"() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('notifications', NEW.id::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "notifications_announce" AFTER INSERT ON "notifications"
  FOR EACH ROW EXECUTE FUNCTION "notifications_announce"();
