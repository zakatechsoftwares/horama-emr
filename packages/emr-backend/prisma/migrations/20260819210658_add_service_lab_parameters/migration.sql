-- CreateTable
CREATE TABLE "service_lab_parameters" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "labParameterId" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_lab_parameters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_lab_parameters_serviceId_labParameterId_key" ON "service_lab_parameters"("serviceId", "labParameterId");

-- AddForeignKey
ALTER TABLE "service_lab_parameters" ADD CONSTRAINT "service_lab_parameters_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_lab_parameters" ADD CONSTRAINT "service_lab_parameters_labParameterId_fkey" FOREIGN KEY ("labParameterId") REFERENCES "lab_parameters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
