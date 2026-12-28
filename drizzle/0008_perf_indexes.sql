CREATE INDEX IF NOT EXISTS `vault_winner` ON `vault` (`winner`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `vault_feedback` ON `vault` (`feedback`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reviews_pool_status` ON `reviews` (`pool`,`status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reviews_status` ON `reviews` (`status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `comments_at` ON `comments` (`at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `events_at` ON `events` (`at`);
