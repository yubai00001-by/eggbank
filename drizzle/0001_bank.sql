CREATE TABLE `allocations` (
	`pool` text NOT NULL,
	`slot` integer NOT NULL,
	`asset` text NOT NULL,
	`winner` text,
	PRIMARY KEY(`pool`, `slot`),
	FOREIGN KEY (`pool`) REFERENCES `pools`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`asset`) REFERENCES `vault`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pool`,`winner`) REFERENCES `tickets`(`pool`,`uid`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `allocations_pool_asset_unique` ON `allocations` (`pool`,`asset`);--> statement-breakpoint
CREATE UNIQUE INDEX `allocations_pool_winner_unique` ON `allocations` (`pool`,`winner`);--> statement-breakpoint
CREATE TABLE `pools` (
	`id` text PRIMARY KEY NOT NULL,
	`donor` text NOT NULL,
	`title` text NOT NULL,
	`status` text NOT NULL,
	`opens_at` integer NOT NULL,
	`draw_at` integer NOT NULL,
	`closed_at` integer,
	`key_count` integer NOT NULL,
	`max_participants` integer NOT NULL,
	`current_count` integer DEFAULT 0 NOT NULL,
	`full_action` text NOT NULL,
	`duration_preset` text NOT NULL,
	`unassigned_keys_policy` text DEFAULT 'return' NOT NULL,
	`rules_json` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`donor`) REFERENCES `users`(`uid`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "phase" CHECK(status IN ('review','scheduled','open','paused','closed','settled','withdrawn')),
	CONSTRAINT "capacity" CHECK(key_count BETWEEN 1 AND 500 AND max_participants BETWEEN key_count AND 5000 AND current_count BETWEEN 0 AND max_participants),
	CONSTRAINT "strategy" CHECK(full_action IN ('draw','lock') AND unassigned_keys_policy='return'),
	CONSTRAINT "duration" CHECK(duration_preset IN ('flash','normal','slow','custom') AND draw_at-opens_at BETWEEN 60000 AND 86400000),
	CONSTRAINT "valid_rules" CHECK(json_valid(rules_json))
);
--> statement-breakpoint
CREATE INDEX `due` ON `pools` (`status`,`draw_at`);--> statement-breakpoint
CREATE TABLE `tickets` (
	`pool` text NOT NULL,
	`uid` text NOT NULL,
	`lot` text NOT NULL,
	`joined_at` integer NOT NULL,
	PRIMARY KEY(`pool`, `uid`),
	FOREIGN KEY (`pool`) REFERENCES `pools`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`uid`) REFERENCES `users`(`uid`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "lot_size" CHECK(length(lot)=48)
);
--> statement-breakpoint
CREATE INDEX `mine` ON `tickets` (`uid`,`pool`);--> statement-breakpoint
CREATE UNIQUE INDEX `tickets_pool_lot_unique` ON `tickets` (`pool`,`lot`);--> statement-breakpoint
CREATE TABLE `users` (
	`uid` text PRIMARY KEY NOT NULL,
	`verified_until` integer NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`game_profile` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "active_flag" CHECK(active IN (0,1))
);
--> statement-breakpoint
CREATE TABLE `vault` (
	`id` text PRIMARY KEY NOT NULL,
	`donor` text NOT NULL,
	`fingerprint` text NOT NULL,
	`ciphertext` text NOT NULL,
	`iv` text NOT NULL,
	`key_version` integer NOT NULL,
	`pool` text,
	`slot` integer,
	`winner` text,
	`first_view` integer,
	`feedback` text,
	FOREIGN KEY (`donor`) REFERENCES `users`(`uid`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pool`) REFERENCES `pools`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pool`,`winner`) REFERENCES `tickets`(`pool`,`uid`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "position" CHECK((pool IS NULL)=(slot IS NULL) AND (slot IS NULL OR slot>=1) AND (winner IS NULL OR pool IS NOT NULL)),
	CONSTRAINT "receipt" CHECK((first_view IS NULL OR winner IS NOT NULL) AND (feedback IS NULL OR (first_view IS NOT NULL AND feedback IN ('ok','invalid'))))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vault_fingerprint_unique` ON `vault` (`fingerprint`);--> statement-breakpoint
CREATE INDEX `inventory` ON `vault` (`donor`,`pool`);--> statement-breakpoint
CREATE UNIQUE INDEX `vault_key_version_iv_unique` ON `vault` (`key_version`,`iv`);--> statement-breakpoint
CREATE UNIQUE INDEX `vault_pool_slot_unique` ON `vault` (`pool`,`slot`);--> statement-breakpoint
CREATE UNIQUE INDEX `vault_pool_winner_unique` ON `vault` (`pool`,`winner`);