CREATE TABLE `demo_favorites` (
	`key` text PRIMARY KEY NOT NULL,
	`member` text NOT NULL,
	`sku` text NOT NULL,
	FOREIGN KEY (`sku`) REFERENCES `demo_products`(`sku`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `demo_member` ON `demo_favorites` (`member`);--> statement-breakpoint
CREATE TABLE `demo_products` (
	`sku` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`cents` integer NOT NULL,
	`stock` integer NOT NULL,
	`active` integer NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`stamp` text,
	`updated` integer NOT NULL
);
