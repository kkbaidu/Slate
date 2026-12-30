ALTER TABLE "booking" ADD COLUMN "client_name" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "plan" jsonb;--> statement-breakpoint
ALTER TABLE "branch" ADD COLUMN "address" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "branch" ADD COLUMN "phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "published" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "business" ADD COLUMN "sample" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "service" ADD COLUMN "photo" text;--> statement-breakpoint
ALTER TABLE "subject" ADD COLUMN "title" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "subject" ADD COLUMN "photo" text;