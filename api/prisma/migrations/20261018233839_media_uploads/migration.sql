/*
  Warnings:

  - You are about to drop the column `url` on the `product_images` table. All the data in the column will be lost.
  - Added the required column `upload_id` to the `product_images` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "MediaProvider" AS ENUM ('CLOUDINARY', 'S3');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('PENDING', 'READY', 'REJECTED', 'EXPIRED', 'DELETED');

-- CreateEnum
CREATE TYPE "UploadPurpose" AS ENUM ('PRODUCT_IMAGE');

-- AlterTable
ALTER TABLE "product_images" DROP COLUMN "url",
ADD COLUMN     "upload_id" UUID NOT NULL;

-- CreateTable
CREATE TABLE "uploads" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "provider" "MediaProvider" NOT NULL,
    "key" TEXT NOT NULL,
    "purpose" "UploadPurpose" NOT NULL,
    "content_type" TEXT NOT NULL,
    "max_bytes" INTEGER NOT NULL,
    "status" "UploadStatus" NOT NULL DEFAULT 'PENDING',
    "bytes" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "url" TEXT,
    "created_by_id" UUID,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "ready_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "uploads_status_expires_at_idx" ON "uploads"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "uploads_business_id_id_key" ON "uploads"("business_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "uploads_provider_key_key" ON "uploads"("provider", "key");

-- CreateIndex
CREATE INDEX "product_images_upload_id_idx" ON "product_images"("upload_id");

-- AddForeignKey
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_business_id_upload_id_fkey" FOREIGN KEY ("business_id", "upload_id") REFERENCES "uploads"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Upload invariants.
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_max_bytes_positive" CHECK ("max_bytes" > 0);
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_ready_is_complete"
  CHECK ("status" <> 'READY' OR ("url" IS NOT NULL AND "bytes" IS NOT NULL AND "ready_at" IS NOT NULL));
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_within_limit" CHECK ("bytes" IS NULL OR "bytes" <= "max_bytes" OR "status" <> 'READY');
