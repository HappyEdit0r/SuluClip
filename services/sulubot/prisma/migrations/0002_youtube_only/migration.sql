-- YouTube only. Nothing is deleted here: what was saved for Discord and Twitch stays in its tables, unused, until the
-- owner deletes it (YouTube Connections, "Left over from before").

ALTER TABLE "Command" ADD COLUMN "random" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "by" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Timer" ADD COLUMN "random" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Viewer" ADD COLUMN "activeSec" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ModLog" ADD COLUMN "msg" TEXT NOT NULL DEFAULT '', ADD COLUMN "state" TEXT NOT NULL DEFAULT '', ADD COLUMN "ref" TEXT NOT NULL DEFAULT '';
CREATE INDEX "ModLog_ws_state_idx" ON "ModLog" ("ws", "state");

-- the roles have YouTube's names now
UPDATE "Command" SET "role" = CASE "role" WHEN 'subscriber' THEN 'member' WHEN 'vip' THEN 'regular' ELSE "role" END WHERE "role" IN ('subscriber', 'vip');
-- what was made for another platform alone is switched off, not deleted
UPDATE "Command" SET "enabled" = false WHERE cardinality("platforms") > 0 AND NOT 'youtube' = ANY("platforms");
UPDATE "Timer" SET "enabled" = false WHERE cardinality("platforms") > 0 AND NOT 'youtube' = ANY("platforms");
UPDATE "Connection" SET "enabled" = false, "status" = 'off' WHERE "platform" IN ('discord', 'twitch');

CREATE TABLE "BuiltinUse" (
  "ws" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "uses" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("ws", "name")
);
CREATE TABLE "Regular" (
  "ws" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "blocked" BOOLEAN NOT NULL DEFAULT false,
  "by" TEXT NOT NULL DEFAULT '',
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("ws", "uid")
);
CREATE TABLE "Quote" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "by" TEXT NOT NULL DEFAULT '',
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Quote_ws_idx" ON "Quote" ("ws");
CREATE TABLE "Song" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "video" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT '',
  "seconds" INTEGER NOT NULL DEFAULT 0,
  "uid" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'waiting',
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Song_ws_status_idx" ON "Song" ("ws", "status", "at");
CREATE TABLE "ChatLog" (
  "id" BIGSERIAL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "video" TEXT NOT NULL DEFAULT '',
  "msg" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "bot" BOOLEAN NOT NULL DEFAULT false,
  "gone" TEXT NOT NULL DEFAULT '',
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ChatLog_ws_id_idx" ON "ChatLog" ("ws", "id");
CREATE INDEX "ChatLog_at_idx" ON "ChatLog" ("at");
