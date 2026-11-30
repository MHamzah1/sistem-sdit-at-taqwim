CREATE TABLE "user_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "user_tokens_purpose" CHECK ("user_tokens"."purpose" in ('ACTIVATION', 'RESET'))
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "activated_at" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_tokens_user_idx" ON "user_tokens" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_phone_unique" UNIQUE("phone");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_identity" CHECK ("users"."email" is not null or "users"."phone" is not null);--> statement-breakpoint
-- Backfill (TGS-022 / DAT-004): akun yang sudah ada dianggap aktif sejak dibuat
-- (kolom baru terisi DEFAULT now() untuk semua baris lama; disamakan dengan created_at).
UPDATE "users" SET "activated_at" = "created_at";--> statement-breakpoint
-- Backfill (TGS-022 / DAT-004): nomor login untuk akun WALI_MURID yang sudah tertaut ke data wali.
-- Hanya nomor berformat baku 62… dan yang tidak dipakai wali bertautan akun lain, agar UNIQUE aman.
UPDATE "users" AS u SET "phone" = g."phone"
FROM "guardians" AS g
WHERE g."user_id" = u."id"
  AND u."phone" IS NULL
  AND g."phone" ~ '^62[1-9][0-9]{7,12}$'
  AND EXISTS (
    SELECT 1 FROM "user_roles" ur JOIN "roles" r ON r."id" = ur."role_id"
    WHERE ur."user_id" = u."id" AND r."code" = 'WALI_MURID'
  )
  AND NOT EXISTS (
    SELECT 1 FROM "guardians" g2
    WHERE g2."phone" = g."phone" AND g2."id" <> g."id" AND g2."user_id" IS NOT NULL
  );
