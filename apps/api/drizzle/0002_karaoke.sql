CREATE TYPE "public"."karaoke_model" AS ENUM('dam', 'joysound', 'other', 'unknown');--> statement-breakpoint
ALTER TABLE "shops" DROP CONSTRAINT "shops_published_fields_required";--> statement-breakpoint
ALTER TABLE "shops" ADD COLUMN "has_karaoke" boolean;--> statement-breakpoint
ALTER TABLE "shops" ADD COLUMN "karaoke_models" "karaoke_model"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_karaoke_models_consistent" CHECK (("shops"."has_karaoke" is true) = (cardinality("shops"."karaoke_models") > 0));--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_karaoke_unknown_alone" CHECK (not ('unknown' = any("shops"."karaoke_models")) or cardinality("shops"."karaoke_models") = 1);--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_published_fields_required" CHECK ("shops"."status" <> 'published' or (
        "shops"."published_at" is not null
        and coalesce(btrim("shops"."introduction"), '') <> ''
        and coalesce(btrim("shops"."address"), '') <> ''
        and "shops"."area_id" is not null
        and "shops"."has_karaoke" is not null
      ));