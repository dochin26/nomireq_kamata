CREATE TYPE "public"."budget_range" AS ENUM('under_1000', '1000_2000', '2000_3000', '3000_5000', 'over_5000');--> statement-breakpoint
CREATE TYPE "public"."seat_type" AS ENUM('standing', 'counter', 'table');--> statement-breakpoint
CREATE TYPE "public"."shop_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TABLE "areas" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "areas_name_unique" UNIQUE("name"),
	CONSTRAINT "areas_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "genres" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "genres_name_unique" UNIQUE("name"),
	CONSTRAINT "genres_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "shop_genres" (
	"shop_id" integer NOT NULL,
	"genre_id" integer NOT NULL,
	CONSTRAINT "shop_genres_shop_id_genre_id_pk" PRIMARY KEY("shop_id","genre_id")
);
--> statement-breakpoint
CREATE TABLE "shop_images" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop_id" integer NOT NULL,
	"object_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_images_object_key_unique" UNIQUE("object_key")
);
--> statement-breakpoint
CREATE TABLE "shop_menus" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop_id" integer NOT NULL,
	"name" text NOT NULL,
	"comment" text,
	"price" integer,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_menus_price_non_negative" CHECK ("shop_menus"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "shops" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"introduction" text,
	"address" text,
	"latitude" double precision,
	"longitude" double precision,
	"google_place_id" text,
	"area_id" integer,
	"seat_types" "seat_type"[] DEFAULT '{}' NOT NULL,
	"budget_lunch" "budget_range",
	"budget_dinner" "budget_range",
	"business_hours" text,
	"regular_holiday" text,
	"website_url" text,
	"instagram_url" text,
	"x_url" text,
	"tabelog_url" text,
	"visited_on" date,
	"status" "shop_status" DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shops_google_place_id_unique" UNIQUE("google_place_id"),
	CONSTRAINT "shops_latitude_range" CHECK ("shops"."latitude" between -90 and 90),
	CONSTRAINT "shops_longitude_range" CHECK ("shops"."longitude" between -180 and 180),
	CONSTRAINT "shops_lat_lng_pair" CHECK (("shops"."latitude" is null) = ("shops"."longitude" is null)),
	CONSTRAINT "shops_published_fields_required" CHECK ("shops"."status" <> 'published' or (
        "shops"."published_at" is not null
        and coalesce(btrim("shops"."introduction"), '') <> ''
        and coalesce(btrim("shops"."address"), '') <> ''
        and "shops"."area_id" is not null
      )),
	CONSTRAINT "shops_website_url_http" CHECK ("shops"."website_url" ~ '^https?://'),
	CONSTRAINT "shops_instagram_url_http" CHECK ("shops"."instagram_url" ~ '^https?://'),
	CONSTRAINT "shops_x_url_http" CHECK ("shops"."x_url" ~ '^https?://'),
	CONSTRAINT "shops_tabelog_url_http" CHECK ("shops"."tabelog_url" ~ '^https?://')
);
--> statement-breakpoint
ALTER TABLE "shop_genres" ADD CONSTRAINT "shop_genres_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_genres" ADD CONSTRAINT "shop_genres_genre_id_genres_id_fk" FOREIGN KEY ("genre_id") REFERENCES "public"."genres"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_images" ADD CONSTRAINT "shop_images_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_menus" ADD CONSTRAINT "shop_menus_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shop_genres_genre_id_idx" ON "shop_genres" USING btree ("genre_id");--> statement-breakpoint
CREATE INDEX "shop_images_shop_id_sort_order_idx" ON "shop_images" USING btree ("shop_id","sort_order");--> statement-breakpoint
CREATE INDEX "shop_menus_shop_id_sort_order_idx" ON "shop_menus" USING btree ("shop_id","sort_order");--> statement-breakpoint
CREATE INDEX "shops_area_id_idx" ON "shops" USING btree ("area_id");--> statement-breakpoint
CREATE INDEX "shops_status_published_at_idx" ON "shops" USING btree ("status","published_at" DESC NULLS LAST);