CREATE TABLE "theme_drafts" (
	"theme_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"values" jsonb NOT NULL,
	"base_id" uuid NOT NULL,
	"saved" integer NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "theme_drafts_theme_id_account_id_pk" PRIMARY KEY("theme_id","account_id")
);
--> statement-breakpoint
ALTER TABLE "theme_drafts" ADD CONSTRAINT "theme_drafts_theme_id_themes_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."themes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_drafts" ADD CONSTRAINT "theme_drafts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theme_drafts" ADD CONSTRAINT "theme_drafts_base_id_theme_versions_id_fk" FOREIGN KEY ("base_id") REFERENCES "public"."theme_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "theme_drafts_account_id_index" ON "theme_drafts" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "theme_drafts_base_id_index" ON "theme_drafts" USING btree ("base_id");