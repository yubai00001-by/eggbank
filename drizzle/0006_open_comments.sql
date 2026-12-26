PRAGMA defer_foreign_keys = ON;
--> statement-breakpoint
CREATE TABLE `comments_new` (
	`id` text PRIMARY KEY NOT NULL,
	`pool` text NOT NULL,
	`uid` text NOT NULL,
	`body` text NOT NULL,
	`share` integer NOT NULL,
	`pinned` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`pool`) REFERENCES `pools`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`uid`) REFERENCES `users`(`uid`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `comments_new` (`id`,`pool`,`uid`,`body`,`share`,`pinned`,`hidden`,`at`)
SELECT `id`,`pool`,`uid`,`body`,`share`,`pinned`,`hidden`,`at` FROM `comments`;
--> statement-breakpoint
DROP TABLE `comments`;
--> statement-breakpoint
ALTER TABLE `comments_new` RENAME TO `comments`;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `thread` ON `comments` (`pool`,`at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `author` ON `comments` (`uid`,`pool`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `broadcast` ON `comments` (`share`,`hidden`,`at`);
