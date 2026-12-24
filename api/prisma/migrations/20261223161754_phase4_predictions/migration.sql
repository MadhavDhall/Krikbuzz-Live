-- CreateTable
CREATE TABLE "predictions" (
    "id" BIGSERIAL NOT NULL,
    "match_id" TEXT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "cycle" INTEGER NOT NULL,
    "innings" INTEGER NOT NULL,
    "over" INTEGER NOT NULL,
    "bucket" TEXT NOT NULL,
    "actual_runs" INTEGER,
    "points_awarded" INTEGER,
    "scored_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "predictions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "predictions_match_id_scored_at_idx" ON "predictions"("match_id", "scored_at");

-- CreateIndex
CREATE UNIQUE INDEX "predictions_user_id_match_id_cycle_innings_over_key" ON "predictions"("user_id", "match_id", "cycle", "innings", "over");

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
