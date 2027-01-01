CREATE TABLE "theme_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"theme_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"values" jsonb NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"author_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "themes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wiki_id" uuid NOT NULL,
	"name" text NOT NULL,
	"admins_only" boolean DEFAULT false NOT NULL,
	"version_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "categories" ALTER COLUMN "overrides" SET DEFAULT '{}'::jsonb;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "theme_id" uuid;--> statement-breakpoint
ALTER TABLE "page_contents" ADD COLUMN "theme_id" uuid;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "theme_id" uuid;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "menu" jsonb;--> statement-breakpoint
ALTER TABLE "wikis" ADD COLUMN "menu_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "theme_versions" ADD CONSTRAINT "theme_versions_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_versions" ADD CONSTRAINT "theme_versions_author_id_accounts_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "themes" ADD CONSTRAINT "themes_wiki_id_wikis_id_fk" FOREIGN KEY ("wiki_id") REFERENCES "public"."wikis"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "theme_versions_number" ON "theme_versions" USING btree ("theme_id","number");--> statement-breakpoint
CREATE INDEX "theme_versions_author_id_index" ON "theme_versions" USING btree ("author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "themes_name" ON "themes" USING btree ("wiki_id",lower("name"));--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wikis" ADD CONSTRAINT "wikis_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
INSERT INTO "themes" ("wiki_id", "name", "version_id") SELECT "id", 'Standard', gen_random_uuid() FROM "wikis";--> statement-breakpoint
INSERT INTO "theme_versions" ("id", "theme_id", "number", "values") SELECT "version_id", "id", 1, '{}' FROM "themes";--> statement-breakpoint
UPDATE "wikis" SET "theme_id" = "themes"."id" FROM "themes" WHERE "themes"."wiki_id" = "wikis"."id";
