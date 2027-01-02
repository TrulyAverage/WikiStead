CREATE TABLE "element_drafts" (
	"element_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"label" text NOT NULL,
	"about" text NOT NULL,
	"fields" jsonb NOT NULL,
	"code" text NOT NULL,
	"css" text NOT NULL,
	"base_id" uuid NOT NULL,
	"saved" integer NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "element_drafts_element_id_account_id_pk" PRIMARY KEY("element_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "element_names" (
	"wiki_id" uuid NOT NULL,
	"name" text NOT NULL,
	"element_id" uuid NOT NULL,
	CONSTRAINT "element_names_wiki_id_name_pk" PRIMARY KEY("wiki_id","name")
);
--> statement-breakpoint
CREATE TABLE "element_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"element_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"label" text NOT NULL,
	"about" text DEFAULT '' NOT NULL,
	"fields" jsonb NOT NULL,
	"document" jsonb NOT NULL,
	"content" boolean NOT NULL,
	"uses" text[] DEFAULT '{}' NOT NULL,
	"css" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"author_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "elements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wiki_id" uuid NOT NULL,
	"name" text NOT NULL,
	"version_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_words" ADD COLUMN "elements" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "element_drafts" ADD CONSTRAINT "element_drafts_element_id_elements_id_fk" FOREIGN KEY ("element_id") REFERENCES "public"."elements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "element_drafts" ADD CONSTRAINT "element_drafts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "element_drafts" ADD CONSTRAINT "element_drafts_base_id_element_versions_id_fk" FOREIGN KEY ("base_id") REFERENCES "public"."element_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "element_names" ADD CONSTRAINT "element_names_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "element_names" ADD CONSTRAINT "element_names_element_id_elements_id_fk" FOREIGN KEY ("element_id") REFERENCES "public"."elements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "element_versions" ADD CONSTRAINT "element_versions_element_id_elements_id_fk" FOREIGN KEY ("element_id") REFERENCES "public"."elements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "element_versions" ADD CONSTRAINT "element_versions_author_id_accounts_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "elements" ADD CONSTRAINT "elements_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "element_drafts_account_id_index" ON "element_drafts" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "element_drafts_base_id_index" ON "element_drafts" USING btree ("base_id");--> statement-breakpoint
CREATE INDEX "element_names_element_id_index" ON "element_names" USING btree ("element_id");--> statement-breakpoint
CREATE UNIQUE INDEX "element_versions_number" ON "element_versions" USING btree ("element_id","number");--> statement-breakpoint
CREATE INDEX "element_versions_author_id_index" ON "element_versions" USING btree ("author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "elements_name" ON "elements" USING btree ("wiki_id","name");