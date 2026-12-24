-- このファイルは drizzle-kit が生成したものを手で調整している。drizzle-kit generate で作り直さないこと。
-- 調整した点:
--   1. published_at → first_published_at は、列の追加と削除を別々に生成して 1 本にまとめた（店舗データがない前提）
--   2. enum → text の変換は、既定値を外してから USING で変換し、既定値を付け直す
--   3. shops_karaoke_unknown_alone は 'unknown' を enum 型で持つため、型の変換前に外して変換後に付け直す
ALTER TABLE "shops" DROP CONSTRAINT "shops_published_fields_required";--> statement-breakpoint
DROP INDEX "shops_status_published_at_idx";--> statement-breakpoint
-- enum[] → text[]。既定値が enum 型のままだと変換できないので、外してから USING で変換し、付け直す
ALTER TABLE "shops" ALTER COLUMN "seat_types" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "shops" ALTER COLUMN "seat_types" SET DATA TYPE text[] USING "seat_types"::text[];--> statement-breakpoint
ALTER TABLE "shops" ALTER COLUMN "seat_types" SET DEFAULT '{}';--> statement-breakpoint
-- shops_karaoke_unknown_alone は 'unknown' を enum 型として保持しているため、型の変換前に外して変換後に付け直す
ALTER TABLE "shops" DROP CONSTRAINT "shops_karaoke_unknown_alone";--> statement-breakpoint
ALTER TABLE "shops" ALTER COLUMN "karaoke_models" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "shops" ALTER COLUMN "karaoke_models" SET DATA TYPE text[] USING "karaoke_models"::text[];--> statement-breakpoint
ALTER TABLE "shops" ALTER COLUMN "karaoke_models" SET DEFAULT '{}';--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_karaoke_unknown_alone" CHECK (not ('unknown' = any("shops"."karaoke_models")) or cardinality("shops"."karaoke_models") = 1);--> statement-breakpoint
ALTER TABLE "shops" ALTER COLUMN "budget_lunch" SET DATA TYPE text USING "budget_lunch"::text;--> statement-breakpoint
ALTER TABLE "shops" ALTER COLUMN "budget_dinner" SET DATA TYPE text USING "budget_dinner"::text;--> statement-breakpoint
ALTER TABLE "areas" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "genres" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "shops" ADD COLUMN "first_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shops" ADD COLUMN "search_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX "shops_status_first_published_at_idx" ON "shops" USING btree ("status","first_published_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_seat_types_valid" CHECK ("shops"."seat_types" <@ ARRAY['standing', 'counter', 'table']::text[]);--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_karaoke_models_valid" CHECK ("shops"."karaoke_models" <@ ARRAY['dam', 'joysound', 'other', 'unknown']::text[]);--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_budget_lunch_valid" CHECK ("shops"."budget_lunch" = any(ARRAY['under_1000', '1000_2000', '2000_3000', '3000_5000', 'over_5000']::text[]));--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_budget_dinner_valid" CHECK ("shops"."budget_dinner" = any(ARRAY['under_1000', '1000_2000', '2000_3000', '3000_5000', 'over_5000']::text[]));--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_published_fields_required" CHECK ("shops"."status" <> 'published' or (
        "shops"."first_published_at" is not null
        and "shops"."latitude" is not null
        and coalesce(btrim("shops"."introduction"), '') <> ''
        and coalesce(btrim("shops"."address"), '') <> ''
        and "shops"."area_id" is not null
        and "shops"."has_karaoke" is not null
      ));--> statement-breakpoint
DROP TYPE "public"."budget_range";--> statement-breakpoint
DROP TYPE "public"."karaoke_model";--> statement-breakpoint
DROP TYPE "public"."seat_type";--> statement-breakpoint
-- published_at は first_published_at に置き換える（どの環境にも店舗データがない前提）
ALTER TABLE "shops" DROP COLUMN "published_at";
