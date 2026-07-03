-- CreateTable
CREATE TABLE "hmo_email_logs" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hmo_email_logs_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "hmo_email_logs" ADD CONSTRAINT "hmo_email_logs_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
