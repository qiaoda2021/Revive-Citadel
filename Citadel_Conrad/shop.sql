CREATE TABLE `demo_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`at` integer NOT NULL,
	`previous` text NOT NULL,
	`current` text NOT NULL,
	`revision` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `demo_orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `demo_customers` (
	`id` text PRIMARY KEY NOT NULL,
	`alias` text NOT NULL,
	`city` text NOT NULL,
	`tier` text NOT NULL,
	`joined` text NOT NULL,
	`display` text NOT NULL,
	`phone` text NOT NULL,
	`email` text NOT NULL,
	`address` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `demo_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`customer` text NOT NULL,
	`ordered` text NOT NULL,
	`product` text NOT NULL,
	`english` text NOT NULL,
	`amount` integer NOT NULL,
	`state` text NOT NULL,
	`ticket` text,
	`opened` text,
	`reason` text,
	`note` text,
	`translation` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`stamp` text,
	FOREIGN KEY (`customer`) REFERENCES `demo_customers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `demo_customer_orders` ON `demo_orders` (`customer`);