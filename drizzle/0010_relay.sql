CREATE TABLE relay_grants (
 asset TEXT PRIMARY KEY NOT NULL REFERENCES vault(id) ON DELETE CASCADE,
 channel TEXT NOT NULL, model TEXT NOT NULL, daily INTEGER NOT NULL, days INTEGER NOT NULL,
 digest TEXT UNIQUE, mask TEXT, expires INTEGER, revoked INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX relay_channel ON relay_grants(channel);
--> statement-breakpoint
CREATE TABLE relay_pauses (channel TEXT PRIMARY KEY NOT NULL, paused INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE relay_calls (
 id TEXT PRIMARY KEY NOT NULL, asset TEXT NOT NULL, channel TEXT NOT NULL, started INTEGER NOT NULL,
 state TEXT NOT NULL, dedup TEXT UNIQUE, tokens INTEGER
);
--> statement-breakpoint
CREATE INDEX relay_calls_time ON relay_calls(started);
--> statement-breakpoint
CREATE INDEX relay_calls_asset ON relay_calls(asset,started);
--> statement-breakpoint
CREATE INDEX relay_calls_channel ON relay_calls(channel,started);
