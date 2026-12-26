CREATE TABLE `comments` (
	`id` text PRIMARY KEY NOT NULL,
	`pool` text NOT NULL,
	`uid` text NOT NULL,
	`body` text NOT NULL,
	`share` integer NOT NULL,
	`pinned` integer DEFAULT 0 NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`pool`) REFERENCES `pools`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`uid`) REFERENCES `users`(`uid`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pool`,`uid`) REFERENCES `tickets`(`pool`,`uid`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `thread` ON `comments` (`pool`,`at`);--> statement-breakpoint
CREATE INDEX `author` ON `comments` (`uid`,`pool`);--> statement-breakpoint
CREATE INDEX `broadcast` ON `comments` (`share`,`hidden`,`at`);--> statement-breakpoint
CREATE TABLE `likes` (
	`comment` text NOT NULL,
	`uid` text NOT NULL,
	PRIMARY KEY(`comment`, `uid`),
	FOREIGN KEY (`comment`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`uid`) REFERENCES `users`(`uid`) ON UPDATE no action ON DELETE no action
);
