-- SuluBot, first version of its tables. SuluBot has its own database: nothing of SuluClip is touched.

CREATE TABLE "Workspace" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "settings" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "Member" (
  "ws" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "role" TEXT NOT NULL,
  "grants" JSONB NOT NULL DEFAULT '{}',
  PRIMARY KEY ("ws", "userId")
);
CREATE INDEX "Member_userId_idx" ON "Member" ("userId");

CREATE TABLE "Connection" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "label" TEXT NOT NULL DEFAULT '',
  "secret" TEXT NOT NULL,
  "meta" JSONB NOT NULL DEFAULT '{}',
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "status" TEXT NOT NULL DEFAULT 'waiting',
  "error" TEXT NOT NULL DEFAULT '',
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "Connection_ws_platform_key" ON "Connection" ("ws", "platform");

CREATE TABLE "Command" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "reply" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'everyone',
  "cooldown" INTEGER NOT NULL DEFAULT 5,
  "userCooldown" INTEGER NOT NULL DEFAULT 10,
  "platforms" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "uses" INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX "Command_ws_name_key" ON "Command" ("ws", "name");

CREATE TABLE "Timer" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "messages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "everyMin" INTEGER NOT NULL DEFAULT 15,
  "minLines" INTEGER NOT NULL DEFAULT 5,
  "platforms" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "at" INTEGER NOT NULL DEFAULT 0,
  "lastAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "linesAt" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "Timer_ws_idx" ON "Timer" ("ws");

CREATE TABLE "Viewer" (
  "ws" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "points" INTEGER NOT NULL DEFAULT 0,
  "messages" INTEGER NOT NULL DEFAULT 0,
  "xp" INTEGER NOT NULL DEFAULT 0,
  "level" INTEGER NOT NULL DEFAULT 0,
  "warnings" INTEGER NOT NULL DEFAULT 0,
  "lastAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("ws", "platform", "uid")
);
CREATE INDEX "Viewer_ws_points_idx" ON "Viewer" ("ws", "points");

CREATE TABLE "Ledger" (
  "id" BIGSERIAL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "delta" INTEGER NOT NULL,
  "why" TEXT NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Ledger_ws_at_idx" ON "Ledger" ("ws", "at");

CREATE TABLE "Giveaway" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "keyword" TEXT NOT NULL,
  "cost" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'open',
  "winners" JSONB NOT NULL DEFAULT '[]',
  "endsAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Giveaway_ws_status_idx" ON "Giveaway" ("ws", "status");

CREATE TABLE "Entry" (
  "giveawayId" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("giveawayId", "platform", "uid")
);

CREATE TABLE "ModLog" (
  "id" BIGSERIAL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "rule" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ModLog_ws_at_idx" ON "ModLog" ("ws", "at");

CREATE TABLE "BotLog" (
  "id" BIGSERIAL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "BotLog_ws_at_idx" ON "BotLog" ("ws", "at");

CREATE TABLE "StreamEvent" (
  "id" BIGSERIAL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "text" TEXT NOT NULL DEFAULT '',
  "dedupe" TEXT NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "StreamEvent_ws_dedupe_key" ON "StreamEvent" ("ws", "dedupe");
CREATE INDEX "StreamEvent_ws_at_idx" ON "StreamEvent" ("ws", "at");

CREATE TABLE "Overlay" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "settings" JSONB NOT NULL DEFAULT '{}',
  "revokedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "Overlay_tokenHash_key" ON "Overlay" ("tokenHash");
CREATE INDEX "Overlay_ws_idx" ON "Overlay" ("ws");

CREATE TABLE "Automation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "trigger" JSONB NOT NULL DEFAULT '{}',
  "conditions" JSONB NOT NULL DEFAULT '{}',
  "actions" JSONB NOT NULL DEFAULT '[]',
  "cooldown" INTEGER NOT NULL DEFAULT 10,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "runs" INTEGER NOT NULL DEFAULT 0,
  "lastAt" TIMESTAMPTZ(3)
);
CREATE INDEX "Automation_ws_idx" ON "Automation" ("ws");

CREATE TABLE "ClipRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "uid" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "seconds" INTEGER NOT NULL DEFAULT 30,
  "status" TEXT NOT NULL DEFAULT 'waiting',
  "job" TEXT NOT NULL DEFAULT '',
  "clip" TEXT NOT NULL DEFAULT '',
  "title" TEXT NOT NULL DEFAULT '',
  "score" INTEGER NOT NULL DEFAULT 0,
  "length" INTEGER NOT NULL DEFAULT 0,
  "url" TEXT NOT NULL DEFAULT '',
  "error" TEXT NOT NULL DEFAULT '',
  "review" TEXT NOT NULL DEFAULT 'none',
  "announcedAt" TIMESTAMPTZ(3),
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ClipRequest_ws_at_idx" ON "ClipRequest" ("ws", "at");
CREATE INDEX "ClipRequest_status_idx" ON "ClipRequest" ("status");

CREATE TABLE "Highlight" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "job" TEXT NOT NULL,
  "streamAt" DOUBLE PRECISION NOT NULL,
  "score" INTEGER NOT NULL,
  "signals" JSONB NOT NULL DEFAULT '{}',
  "status" TEXT NOT NULL DEFAULT 'new',
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Highlight_ws_at_idx" ON "Highlight" ("ws", "at");

CREATE TABLE "Ticket" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "guild" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMPTZ(3)
);
CREATE INDEX "Ticket_ws_status_idx" ON "Ticket" ("ws", "status");
CREATE UNIQUE INDEX "Ticket_channel_key" ON "Ticket" ("channel");

CREATE TABLE "RoleMenu" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "ws" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL DEFAULT '',
  "title" TEXT NOT NULL,
  "roles" JSONB NOT NULL DEFAULT '[]'
);
CREATE INDEX "RoleMenu_ws_idx" ON "RoleMenu" ("ws");

CREATE TABLE "AiUse" (
  "ws" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "tokens" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("ws", "day")
);

CREATE TABLE "DayStat" (
  "ws" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "messages" INTEGER NOT NULL DEFAULT 0,
  "commands" INTEGER NOT NULL DEFAULT 0,
  "moderated" INTEGER NOT NULL DEFAULT 0,
  "clips" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("ws", "day", "platform")
);
