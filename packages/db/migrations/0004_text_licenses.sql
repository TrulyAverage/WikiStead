ALTER TABLE "page_contents" ADD COLUMN "license" "content_license";--> statement-breakpoint
UPDATE "page_contents" SET "license" = "wikis"."content_license" FROM "pages", "wikis" WHERE "pages"."id" = "page_contents"."page_id" AND "wikis"."id" = "pages"."wiki_id";--> statement-breakpoint
ALTER TABLE "page_contents" ALTER COLUMN "license" SET NOT NULL;
