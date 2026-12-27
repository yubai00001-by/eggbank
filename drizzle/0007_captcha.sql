CREATE TABLE `captcha_state` (
	`digest` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`subject` text NOT NULL,
	`target_x` integer,
	`until` integer NOT NULL,
	CONSTRAINT "captcha_kind" CHECK(kind IN ('challenge','pass')),
	CONSTRAINT "captcha_target" CHECK((kind='challenge')=(target_x IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `captcha_expiry` ON `captcha_state` (`until`);
