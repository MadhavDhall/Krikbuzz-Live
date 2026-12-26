ALTER TABLE "matches" ADD COLUMN "scheduled_at" TIMESTAMP(3);
CREATE INDEX "matches_status_scheduled_at_idx" ON "matches"("status", "scheduled_at");
CREATE INDEX "matches_created_at_id_idx" ON "matches"("created_at" DESC, "id" DESC);
