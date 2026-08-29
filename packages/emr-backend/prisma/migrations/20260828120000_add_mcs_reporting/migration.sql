-- AlterTable
ALTER TABLE "services" ADD COLUMN "resultTemplate" TEXT;

-- CreateTable
CREATE TABLE "antibiotics" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "class" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "antibiotics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "antibiotics_name_key" ON "antibiotics"("name");
