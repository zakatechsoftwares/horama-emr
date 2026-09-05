-- CreateTable
CREATE TABLE "operation_note_images" (
    "id" TEXT NOT NULL,
    "operationNoteId" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "caption" TEXT,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operation_note_images_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "operation_note_images" ADD CONSTRAINT "operation_note_images_operationNoteId_fkey" FOREIGN KEY ("operationNoteId") REFERENCES "operation_notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_note_images" ADD CONSTRAINT "operation_note_images_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
