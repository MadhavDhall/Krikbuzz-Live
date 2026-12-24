-- Existing chat messages have no reliable cycle information and remain archived.
ALTER TABLE "chat_messages" ADD COLUMN "cycle" INTEGER;

DROP INDEX "chat_messages_match_id_created_at_idx";
CREATE INDEX "chat_messages_match_id_cycle_created_at_idx"
ON "chat_messages"("match_id", "cycle", "created_at" DESC);
