CREATE TYPE "public"."revision_kind" AS ENUM('create', 'edit', 'restore', 'rename', 'delete', 'undelete');--> statement-breakpoint
CREATE TABLE "categories" (
	"wiki_id" uuid NOT NULL,
	"name" text NOT NULL,
	"overrides" jsonb NOT NULL,
	CONSTRAINT "categories_wiki_id_name_pk" PRIMARY KEY("wiki_id","name")
);
--> statement-breakpoint
CREATE TABLE "page_contents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"title" text NOT NULL,
	"tags" text[] NOT NULL,
	"document" jsonb NOT NULL,
	"hidden_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wiki_id" uuid NOT NULL,
	"category" text NOT NULL,
	"name" text NOT NULL,
	"content_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "redirects" (
	"wiki_id" uuid NOT NULL,
	"category" text NOT NULL,
	"name" text NOT NULL,
	"page_id" uuid NOT NULL,
	CONSTRAINT "redirects_wiki_id_category_name_pk" PRIMARY KEY("wiki_id","category","name")
);
--> statement-breakpoint
CREATE TABLE "revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wiki_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"kind" "revision_kind" NOT NULL,
	"content_id" uuid NOT NULL,
	"category" text NOT NULL,
	"name" text NOT NULL,
	"author_id" uuid NOT NULL,
	"summary" text NOT NULL,
	"summary_hidden_at" timestamp with time zone,
	"restored_from" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_contents" ADD CONSTRAINT "page_contents_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "redirects" ADD CONSTRAINT "redirects_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "redirects" ADD CONSTRAINT "redirects_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_content_id_page_contents_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."page_contents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_author_id_accounts_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_contents_page_id_index" ON "page_contents" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "page_contents_tags_index" ON "page_contents" USING gin ("tags");--> statement-breakpoint
CREATE UNIQUE INDEX "pages_address" ON "pages" USING btree ("wiki_id","category","name") WHERE "pages"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "redirects_page_id_index" ON "redirects" USING btree ("page_id");--> statement-breakpoint
CREATE UNIQUE INDEX "revisions_number" ON "revisions" USING btree ("page_id","number");--> statement-breakpoint
CREATE INDEX "revisions_wiki_id_created_at_id_index" ON "revisions" USING btree ("wiki_id","created_at","id");--> statement-breakpoint
CREATE INDEX "revisions_content_id_index" ON "revisions" USING btree ("content_id");--> statement-breakpoint
CREATE INDEX "revisions_author_id_index" ON "revisions" USING btree ("author_id");