CREATE TABLE `rates` (
	`bucket` text PRIMARY KEY NOT NULL,
	`n` integer NOT NULL,
	`until` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`sid` text PRIMARY KEY NOT NULL,
	`uid` text NOT NULL,
	`access` text NOT NULL,
	`token` text NOT NULL,
	`expires` integer NOT NULL,
	`checked` integer NOT NULL,
	`idle` integer NOT NULL,
	`until` integer NOT NULL,
	`lease` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`uid`) REFERENCES `users`(`uid`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `oauth_states` (
	`digest` text PRIMARY KEY NOT NULL,
	`until` integer NOT NULL
);
