CREATE TABLE "innings_summaries" (
    "id" BIGSERIAL NOT NULL,
    "match_id" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL,
    "innings" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "highlights" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "innings_summaries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "innings_summaries_match_id_cycle_innings_key"
ON "innings_summaries"("match_id", "cycle", "innings");
CREATE INDEX "innings_summaries_match_id_cycle_created_at_idx"
ON "innings_summaries"("match_id", "cycle", "created_at");
ALTER TABLE "innings_summaries"
ADD CONSTRAINT "innings_summaries_match_id_fkey"
FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
