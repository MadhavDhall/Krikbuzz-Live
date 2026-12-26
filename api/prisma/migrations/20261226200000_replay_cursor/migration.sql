ALTER TABLE "matches"
ADD COLUMN "replay_source" TEXT,
ADD COLUMN "replay_position" INTEGER NOT NULL DEFAULT 0;
