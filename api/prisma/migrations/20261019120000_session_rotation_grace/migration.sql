-- A refresh token exchanged moments ago may be retried (lost response, second browser tab).
ALTER TABLE "sessions" ADD COLUMN "rotated_at" TIMESTAMP(3);

-- Only a revoked session can have been exchanged.
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_rotated_implies_revoked" CHECK ("rotated_at" IS NULL OR "revoked_at" IS NOT NULL);
