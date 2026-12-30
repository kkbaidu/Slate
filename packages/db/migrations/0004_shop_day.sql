ALTER TABLE "branch" ADD COLUMN "queue_open" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD COLUMN "preferred_id" uuid;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD COLUMN "booking_id" uuid;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD COLUMN "token_hash" text;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_preferred_id_business_id_subject_id_business_id_fk" FOREIGN KEY ("preferred_id","business_id") REFERENCES "public"."subject"("id","business_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_booking_id_business_id_booking_id_business_id_fk" FOREIGN KEY ("booking_id","business_id") REFERENCES "public"."booking"("id","business_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_business_id_token_hash_unique" UNIQUE("business_id","token_hash");