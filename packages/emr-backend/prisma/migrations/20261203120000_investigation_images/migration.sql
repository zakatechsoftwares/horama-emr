-- Move scan images stored inline (data: URIs) out of investigations.resultData into
-- their own table, replacing each url with an "inline-image://" reference. The
-- image data is copied, not lost; lists of investigations become small again.
CREATE TABLE "investigation_images" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "mimeType" TEXT,
    "dataUri" TEXT NOT NULL,
    "contentHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "investigation_images_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "investigation_images_investigationId_idx" ON "investigation_images"("investigationId");

INSERT INTO "investigation_images" ("id", "investigationId", "mimeType", "dataUri", "contentHash")
SELECT i."id" || '_' || e.ord, i."id", e.img->>'mimeType', e.img->>'url', md5(e.img->>'url')
FROM "investigations" i
CROSS JOIN LATERAL jsonb_array_elements(i."resultData"->'images') WITH ORDINALITY AS e(img, ord)
WHERE jsonb_typeof(i."resultData") = 'object'
  AND jsonb_typeof(i."resultData"->'images') = 'array'
  AND e.img->>'url' LIKE 'data:%';

UPDATE "investigations" i
SET "resultData" = jsonb_set(
  i."resultData",
  '{images}',
  (
    SELECT jsonb_agg(
      CASE WHEN e.img->>'url' LIKE 'data:%'
        THEN e.img
          || jsonb_build_object('url', 'inline-image://' || i."id" || '/' || i."id" || '_' || e.ord)
          || jsonb_build_object('contentHash', md5(e.img->>'url'))
        ELSE e.img
      END
      ORDER BY e.ord
    )
    FROM jsonb_array_elements(i."resultData"->'images') WITH ORDINALITY AS e(img, ord)
  )
)
WHERE jsonb_typeof(i."resultData") = 'object'
  AND jsonb_typeof(i."resultData"->'images') = 'array'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(i."resultData"->'images') AS x(img) WHERE x.img->>'url' LIKE 'data:%'
  );
