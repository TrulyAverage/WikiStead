CREATE TYPE "public"."revert_result" AS ENUM('reverted', 'left');--> statement-breakpoint
CREATE TYPE "public"."waiting_kind" AS ENUM('create', 'edit', 'rename', 'upload', 'replace');--> statement-breakpoint
CREATE TYPE "public"."waiting_status" AS ENUM('waiting', 'declined');--> statement-breakpoint
ALTER TYPE "public"."file_event_kind" ADD VALUE 'revert';--> statement-breakpoint
ALTER TYPE "public"."revision_kind" ADD VALUE 'revert';--> statement-breakpoint
ALTER TYPE "public"."wiki_status" ADD VALUE 'suspended';--> statement-breakpoint
CREATE TABLE "account_addresses" (
	"account_id" uuid NOT NULL,
	"address" text NOT NULL,
	"day" date NOT NULL,
	CONSTRAINT "account_addresses_account_id_address_day_pk" PRIMARY KEY("account_id","address","day")
);
--> statement-breakpoint
CREATE TABLE "blocks" (
	"wiki_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"blocked_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "blocks_wiki_id_account_id_pk" PRIMARY KEY("wiki_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "page_words" (
	"page_id" uuid PRIMARY KEY NOT NULL,
	"content_id" uuid NOT NULL,
	"words" "tsvector" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wiki_id" uuid NOT NULL,
	"to_operator" boolean NOT NULL,
	"reporter_id" uuid,
	"page_id" uuid,
	"file_id" uuid,
	"person_id" uuid,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	"settled_by" uuid,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "revert_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"revert_id" uuid NOT NULL,
	"page_id" uuid,
	"file_id" uuid,
	"change_id" uuid,
	"result" "revert_result" NOT NULL,
	"reason" text,
	"what" text DEFAULT '' NOT NULL,
	"number" integer
);
--> statement-breakpoint
CREATE TABLE "reverts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wiki_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"since" timestamp with time zone,
	"until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone,
	"undone_by" uuid
);
--> statement-breakpoint
CREATE TABLE "waiting_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wiki_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"kind" "waiting_kind" NOT NULL,
	"status" "waiting_status" DEFAULT 'waiting' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"page_id" uuid,
	"base" integer,
	"category" text DEFAULT '' NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"keep_redirect" boolean DEFAULT true NOT NULL,
	"content" jsonb,
	"license" "content_license",
	"file_id" uuid,
	"file" jsonb,
	"stored_bytes" integer DEFAULT 0 NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"reason" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"revert_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "moderation_log" ALTER COLUMN "wiki_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
ALTER TABLE "file_versions" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "file_versions" ADD COLUMN "deleted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "file_versions" ADD COLUMN "revert_id" uuid;--> statement-breakpoint
ALTER TABLE "file_versions" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "deleted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "revert_id" uuid;--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "approvals" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "account_addresses" ADD CONSTRAINT "account_addresses_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocked_by_accounts_id_fk" FOREIGN KEY ("blocked_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_words" ADD CONSTRAINT "page_words_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_id_accounts_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_person_id_accounts_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_settled_by_accounts_id_fk" FOREIGN KEY ("settled_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revert_items" ADD CONSTRAINT "revert_items_revert_id_reverts_id_fk" FOREIGN KEY ("revert_id") REFERENCES "public"."reverts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revert_items" ADD CONSTRAINT "revert_items_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revert_items" ADD CONSTRAINT "revert_items_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revert_items" ADD CONSTRAINT "revert_items_change_id_waiting_changes_id_fk" FOREIGN KEY ("change_id") REFERENCES "public"."waiting_changes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reverts" ADD CONSTRAINT "reverts_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reverts" ADD CONSTRAINT "reverts_target_id_accounts_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reverts" ADD CONSTRAINT "reverts_actor_id_accounts_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reverts" ADD CONSTRAINT "reverts_undone_by_accounts_id_fk" FOREIGN KEY ("undone_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiting_changes" ADD CONSTRAINT "waiting_changes_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiting_changes" ADD CONSTRAINT "waiting_changes_author_id_accounts_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiting_changes" ADD CONSTRAINT "waiting_changes_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiting_changes" ADD CONSTRAINT "waiting_changes_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiting_changes" ADD CONSTRAINT "waiting_changes_decided_by_accounts_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiting_changes" ADD CONSTRAINT "waiting_changes_revert_id_reverts_id_fk" FOREIGN KEY ("revert_id") REFERENCES "public"."reverts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_addresses_address_index" ON "account_addresses" USING btree ("address");--> statement-breakpoint
CREATE INDEX "account_addresses_day_index" ON "account_addresses" USING btree ("day");--> statement-breakpoint
CREATE INDEX "blocks_expires_at_index" ON "blocks" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "page_words_words_index" ON "page_words" USING gin ("words");--> statement-breakpoint
CREATE INDEX "reports_wiki_id_to_operator_settled_at_index" ON "reports" USING btree ("wiki_id","to_operator","settled_at");--> statement-breakpoint
CREATE INDEX "reports_page_id_index" ON "reports" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "reports_file_id_index" ON "reports" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "revert_items_revert_id_index" ON "revert_items" USING btree ("revert_id");--> statement-breakpoint
CREATE INDEX "revert_items_page_id_index" ON "revert_items" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "revert_items_file_id_index" ON "revert_items" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "revert_items_change_id_index" ON "revert_items" USING btree ("change_id");--> statement-breakpoint
CREATE INDEX "reverts_wiki_id_target_id_index" ON "reverts" USING btree ("wiki_id","target_id");--> statement-breakpoint
CREATE UNIQUE INDEX "waiting_page" ON "waiting_changes" USING btree ("author_id","page_id","kind") WHERE "waiting_changes"."status" = 'waiting' and "waiting_changes"."kind" in ('edit', 'rename');--> statement-breakpoint
CREATE UNIQUE INDEX "waiting_address" ON "waiting_changes" USING btree ("author_id","wiki_id","category","name") WHERE "waiting_changes"."status" = 'waiting' and "waiting_changes"."kind" = 'create';--> statement-breakpoint
CREATE UNIQUE INDEX "waiting_image" ON "waiting_changes" USING btree ("author_id","wiki_id","name") WHERE "waiting_changes"."status" = 'waiting' and "waiting_changes"."kind" in ('upload', 'replace');--> statement-breakpoint
CREATE INDEX "waiting_changes_wiki_id_status_changed_at_id_index" ON "waiting_changes" USING btree ("wiki_id","status","changed_at","id");--> statement-breakpoint
CREATE INDEX "waiting_changes_page_id_index" ON "waiting_changes" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "waiting_changes_file_id_index" ON "waiting_changes" USING btree ("file_id");--> statement-breakpoint
ALTER TABLE "file_versions" ADD CONSTRAINT "file_versions_revert_id_reverts_id_fk" FOREIGN KEY ("revert_id") REFERENCES "public"."reverts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_versions" ADD CONSTRAINT "file_versions_approved_by_accounts_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_revert_id_reverts_id_fk" FOREIGN KEY ("revert_id") REFERENCES "public"."reverts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_approved_by_accounts_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "revisions" SET "deleted" = true WHERE "kind" = 'delete';--> statement-breakpoint
UPDATE "file_versions" SET "deleted" = "file_versions"."kind" = 'delete', "description" = "files"."description" FROM "files" WHERE "files"."id" = "file_versions"."file_id";
