ALTER TABLE "users" ADD COLUMN "name_confirmed_at" timestamp with time zone;--> statement-breakpoint
WITH normalized AS (
  SELECT
    "id",
    regexp_replace(
      "name",
      E'^[[:space:]\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[[:space:]\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+$',
      '',
      'g'
    ) AS "trimmed_name"
  FROM "users"
  WHERE "name_confirmed_at" IS NULL
)
UPDATE "users" AS u
SET "name_confirmed_at" = u."created_at"
FROM normalized AS n
WHERE u."id" = n."id"
  AND n."trimmed_name" <> ''
  AND char_length(n."trimmed_name") <= 120
  AND u."name" !~ E'[\u0001-\u001F\u007F-\u009F\u2028\u2029]'
  AND lower(n."trimmed_name") <> lower(split_part(u."email", '@', 1));
