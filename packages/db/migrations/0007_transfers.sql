CREATE TYPE "public"."transfer_kind" AS ENUM('export', 'restore');--> statement-breakpoint
CREATE TYPE "public"."transfer_status" AS ENUM('waiting', 'running', 'ready', 'failed');--> statement-breakpoint
ALTER TYPE "public"."wiki_status" ADD VALUE 'restoring';--> statement-breakpoint
ALTER TYPE "public"."wiki_status" ADD VALUE 'deleted';--> statement-breakpoint
CREATE TABLE "transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "transfer_kind" NOT NULL,
	"status" "transfer_status" DEFAULT 'waiting' NOT NULL,
	"wiki_id" uuid,
	"address" text NOT NULL,
	"name" text NOT NULL,
	"account_id" uuid,
	"path" text,
	"bytes" bigint,
	"done" integer DEFAULT 0 NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"problem" jsonb,
	"attempts" integer DEFAULT 0 NOT NULL,
	"seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "imported_into" uuid;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "imported_name" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "imported_role" "member_role";--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "delete_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "status_before" "wiki_status";--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "deleted_reason" text;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "export_refused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "export_refused_reason" text;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "restored_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "transfers_one_at_a_time" ON "transfers" USING btree ("wiki_id") WHERE "transfers"."status" in ('waiting', 'running');--> statement-breakpoint
CREATE INDEX "transfers_status_created_at_index" ON "transfers" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "transfers_account_id_index" ON "transfers" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_imported_into_wikis_id_fk" FOREIGN KEY ("imported_into") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_imported_into_index" ON "accounts" USING btree ("imported_into") WHERE "accounts"."imported_into" is not null;--> statement-breakpoint
CREATE INDEX "file_versions_approved_by_index" ON "file_versions" USING btree ("approved_by") WHERE "file_versions"."approved_by" is not null;--> statement-breakpoint
CREATE INDEX "file_versions_revert_id_index" ON "file_versions" USING btree ("revert_id") WHERE "file_versions"."revert_id" is not null;--> statement-breakpoint
CREATE INDEX "moderation_log_actor_id_index" ON "moderation_log" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "moderation_log_target_id_index" ON "moderation_log" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "revisions_approved_by_index" ON "revisions" USING btree ("approved_by") WHERE "revisions"."approved_by" is not null;--> statement-breakpoint
CREATE INDEX "revisions_revert_id_index" ON "revisions" USING btree ("revert_id") WHERE "revisions"."revert_id" is not null;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_imported" CHECK ("accounts"."imported_into" is null or ("accounts"."deleted_at" is not null and "accounts"."email" = '' and "accounts"."password_hash" = '' and "accounts"."email_verified_at" is null and not "accounts"."is_operator"));