CREATE TABLE `guard_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`method` text NOT NULL,
	`resource` text NOT NULL,
	`status` integer NOT NULL,
	`decision` text NOT NULL,
	`reason` text NOT NULL,
	`priority` integer NOT NULL,
	`wait` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `guard_event_time` ON `guard_events` (`at`);