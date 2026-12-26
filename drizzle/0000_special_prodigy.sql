CREATE TABLE `draws` (
	`id` integer PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`ends` integer NOT NULL,
	`codes` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `entries` (
	`draw` integer NOT NULL,
	`uid` text NOT NULL,
	`lot` text NOT NULL,
	PRIMARY KEY(`draw`, `uid`)
);
--> statement-breakpoint
CREATE TABLE `owner` (
	`id` integer PRIMARY KEY NOT NULL,
	`uid` text NOT NULL
);
