ALTER TABLE relay_pauses ADD COLUMN billing TEXT NOT NULL DEFAULT 'output' CHECK(billing IN ('output','dispatch'));
--> statement-breakpoint
ALTER TABLE relay_calls ADD COLUMN billing TEXT NOT NULL DEFAULT 'legacy' CHECK(billing IN ('legacy','output','dispatch'));
