-- CreateTable
CREATE TABLE "lab_reference_ranges" (
    "id" TEXT NOT NULL,
    "labParameterId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "rangeText" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "lab_reference_ranges_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "lab_reference_ranges" ADD CONSTRAINT "lab_reference_ranges_labParameterId_fkey" FOREIGN KEY ("labParameterId") REFERENCES "lab_parameters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
