ALTER TABLE `sessions` ADD COLUMN `human_until` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `pools_donor` ON `pools` (`donor`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `sessions_until` ON `sessions` (`until`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `sessions_uid` ON `sessions` (`uid`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `oauth_states_until` ON `oauth_states` (`until`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rates_until` ON `rates` (`until`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `signals_at` ON `signals` (`at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reviews_at` ON `reviews` (`at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `events_kind_at` ON `events` (`kind`,`at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `events_target_kind_at` ON `events` (`target`,`kind`,`at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notices_pending` ON `notices` (`sent`,`retry`);
