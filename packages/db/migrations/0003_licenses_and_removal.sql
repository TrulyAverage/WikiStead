CREATE TYPE "public"."content_license" AS ENUM('cc-by-sa-4.0', 'cc-by-4.0', 'cc0-1.0', 'all-rights-reserved');--> statement-breakpoint
CREATE TABLE "retired_usernames" (
	"hash" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "content_license" "content_license" DEFAULT 'cc-by-sa-4.0' NOT NULL;