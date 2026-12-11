-- CreateEnum
CREATE TYPE "LabDiscipline" AS ENUM ('HAEMATOLOGY', 'IMMUNOLOGY', 'CHEMICAL_PATHOLOGY', 'MICROBIOLOGY', 'HISTOPATHOLOGY');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('DEPOSIT', 'DEDUCTION', 'REFUND');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'DOCTOR', 'NURSE', 'PHARMACIST', 'PHARMACY_TECH', 'RECEPTIONIST', 'CASHIER', 'ACCOUNTANT', 'PROPRIETOR', 'LAB_TECHNICIAN', 'LAB_SCIENTIST', 'RADIOLOGIST', 'PHYSIOTHERAPIST');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('OUT_OF_POCKET', 'INSURANCE', 'FAMILY_DEFERRED', 'FAMILY_ACCOUNT', 'CORPORATE_DEFERRED');

-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('WAITING_TRIAGE', 'WAITING_DOCTOR', 'WITH_DOCTOR', 'WAITING_RESULTS', 'WAITING_PHARMACY', 'WAITING_PAYMENT', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EncounterType" AS ENUM ('OUTPATIENT', 'INPATIENT', 'EMERGENCY', 'DIRECT_LAB', 'MEDICAL_REPORT', 'DEATH_CERTIFICATE');

-- CreateEnum
CREATE TYPE "EncounterStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'LOCKED');

-- CreateEnum
CREATE TYPE "ConsultationPlace" AS ENUM ('CLINIC', 'EMERGENCY', 'INPATIENT_WARD');

-- CreateEnum
CREATE TYPE "PrescriptionStatus" AS ENUM ('PENDING', 'DISPENSED', 'PARTIAL', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InvestigationStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'PARTIAL', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AdmissionStatus" AS ENUM ('PENDING_PAYMENT', 'PENDING_BED_ASSIGNMENT', 'ACTIVE', 'DISCHARGED');

-- CreateEnum
CREATE TYPE "BedStatus" AS ENUM ('AVAILABLE', 'OCCUPIED', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIAL', 'PAID', 'WAIVED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK_TRANSFER', 'POS', 'INSURANCE', 'PAYMENT_LINK', 'FAMILY_ACCOUNT', 'PATIENT_WALLET');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'REVIEWED', 'APPROVED', 'REJECTED', 'DELIVERY_ACKNOWLEDGED', 'RECEIPTS_VERIFIED', 'RECEIPTS_REJECTED');

-- CreateEnum
CREATE TYPE "InsuranceClaimStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'ACKNOWLEDGED', 'APPROVED', 'REJECTED', 'PAID');

-- CreateEnum
CREATE TYPE "DrugForm" AS ENUM ('TABLET', 'CAPSULE', 'SYRUP', 'SUSPENSION', 'INJECTION', 'IV_FLUID', 'CREAM', 'OINTMENT', 'DROPS', 'INHALER', 'SUPPOSITORY', 'SACHET', 'PATCH', 'CONSUMABLE', 'OTHER');

-- CreateEnum
CREATE TYPE "StockAlertType" AS ENUM ('CRITICALLY_LOW', 'NEAR_EXPIRY', 'FAST_MOVING', 'SLOW_MOVING', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AdministrationStatus" AS ENUM ('GIVEN', 'MISSED', 'REFUSED');

-- CreateEnum
CREATE TYPE "ServiceCategory" AS ENUM ('CONSULTATION', 'PROCEDURE', 'SURGICAL_PROCEDURE', 'LABOUR', 'ULTRASOUND', 'AMENITY_WARD', 'ANC', 'INVESTIGATION', 'NURSING', 'WARD', 'OTHER', 'RADIOLOGY', 'LABORATORY', 'BLOOD_BANK', 'REGISTRATION');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('QUEUE_UPDATE', 'PRESCRIPTION_READY', 'INVESTIGATION_ORDERED', 'RESULT_AVAILABLE', 'INVOICE_GENERATED', 'PAYMENT_RECEIVED', 'STOCK_ALERT', 'APPROVAL_REQUEST', 'CREDIT_LIMIT_ALERT', 'GENERAL', 'PURCHASE_REQUISITION', 'LABOUR_UPDATE', 'THEATER_UPDATE');

-- CreateEnum
CREATE TYPE "TheaterCaseStatus" AS ENUM ('SCHEDULED', 'READY', 'CHECKED_IN', 'IN_PROGRESS', 'RECOVERY', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AncBillingPlan" AS ENUM ('PAY_AS_YOU_GO', 'ALL_INCLUSIVE');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('DRAFT', 'APPROVED', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'APPROVED', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ConsentCaptureMethod" AS ENUM ('DIGITAL_SIGNATURE', 'BIOMETRIC_THUMB', 'UNSIGNED');

-- CreateEnum
CREATE TYPE "BloodGroup" AS ENUM ('A_POSITIVE', 'A_NEGATIVE', 'B_POSITIVE', 'B_NEGATIVE', 'AB_POSITIVE', 'AB_NEGATIVE', 'O_POSITIVE', 'O_NEGATIVE');

-- CreateEnum
CREATE TYPE "BloodComponent" AS ENUM ('WHOLE_BLOOD', 'PACKED_RED_CELLS', 'FRESH_FROZEN_PLASMA', 'PLATELETS', 'CRYOPRECIPITATE');

-- CreateEnum
CREATE TYPE "BloodUnitStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'ISSUED', 'TRANSFUSED', 'EXPIRED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "TransfusionRequestStatus" AS ENUM ('PENDING', 'CROSSMATCH_PENDING', 'CROSSMATCH_COMPLETE', 'AWAITING_AUTHORIZATION', 'READY', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CrossMatchResult" AS ENUM ('PENDING', 'COMPATIBLE', 'INCOMPATIBLE');

-- CreateEnum
CREATE TYPE "TransfusionReactionSeverity" AS ENUM ('NONE', 'MILD', 'MODERATE', 'SEVERE');

-- CreateEnum
CREATE TYPE "FractureManagementType" AS ENUM ('CONSERVATIVE', 'SURGICAL');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "phone" TEXT,
    "transactionPin" TEXT,
    "paymentOtp" TEXT,
    "paymentOtpExpiry" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "canApproveFinance" BOOLEAN NOT NULL DEFAULT false,
    "isHeadOfCadre" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "baseSalary" DECIMAL(12,2) DEFAULT 0,
    "bankCode" TEXT,
    "bankAccountNumber" TEXT,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patients" (
    "id" TEXT NOT NULL,
    "hospitalNumber" TEXT NOT NULL,
    "legacyHospitalNumber" TEXT,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "dob" TIMESTAMP(3),
    "dobEstimated" BOOLEAN NOT NULL DEFAULT false,
    "guardianPatientId" TEXT,
    "gestationAtBirthWeeks" DOUBLE PRECISION,
    "gender" "Gender",
    "bloodGroup" "BloodGroup",
    "phone" TEXT,
    "address" TEXT,
    "city" TEXT,
    "state" TEXT,
    "email" TEXT,
    "nextOfKinFirstName" TEXT,
    "nextOfKinLastName" TEXT,
    "nextOfKinPhone" TEXT,
    "nextOfKinRelationship" TEXT,
    "paymentType" "PaymentType" NOT NULL DEFAULT 'OUT_OF_POCKET',
    "hmoCompanyId" TEXT,
    "familyProfileId" TEXT,
    "corporateOrganizationId" TEXT,
    "corporateIdNumber" TEXT,
    "corporateRelationship" TEXT,
    "corporateStaffName" TEXT,
    "corporateCostCenter" TEXT,
    "insurancePolicyNo" TEXT,
    "creditLimit" DECIMAL(12,2),
    "outstandingBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "walletBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "registeredById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "familyApprovalStatus" "ApprovalStatus",

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_documents" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "fileUrl" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorId" TEXT,
    "nurseId" TEXT,
    "status" "VisitStatus" NOT NULL DEFAULT 'WAITING_TRIAGE',
    "type" "EncounterType" NOT NULL DEFAULT 'OUTPATIENT',
    "queueNumber" INTEGER NOT NULL,
    "visitDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedOutAt" TIMESTAMP(3),
    "notes" TEXT,
    "checkedInById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vital_signs" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "temperature" DOUBLE PRECISION,
    "bloodPressureSystolic" INTEGER,
    "bloodPressureDiastolic" INTEGER,
    "pulseRate" INTEGER,
    "respiratoryRate" INTEGER,
    "spo2" DOUBLE PRECISION,
    "weight" DOUBLE PRECISION,
    "height" DOUBLE PRECISION,
    "bmi" DOUBLE PRECISION,
    "painScore" INTEGER,
    "gcs" INTEGER,
    "bloodGlucose" DOUBLE PRECISION,
    "urinalysis" TEXT,
    "urinalysisProtein" TEXT,
    "urinalysisGlucose" TEXT,
    "notes" TEXT,
    "headCircumference" DOUBLE PRECISION,
    "muac" DOUBLE PRECISION,
    "pews" JSONB,
    "pewsScore" INTEGER,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vital_signs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_parameters" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "refRange" TEXT,
    "criticalLow" DOUBLE PRECISION,
    "criticalHigh" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lab_parameters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_reference_ranges" (
    "id" TEXT NOT NULL,
    "labParameterId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "rangeText" TEXT NOT NULL,
    "minAgeDays" INTEGER,
    "maxAgeDays" INTEGER,
    "sex" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "lab_reference_ranges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "antibiotics" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "class" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "antibiotics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_lab_parameters" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "labParameterId" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_lab_parameters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "encounters" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "visitId" TEXT,
    "doctorId" TEXT,
    "createdById" TEXT,
    "type" "EncounterType" NOT NULL DEFAULT 'OUTPATIENT',
    "status" "EncounterStatus" NOT NULL DEFAULT 'DRAFT',
    "consultationPlace" "ConsultationPlace" NOT NULL DEFAULT 'CLINIC',
    "consultationType" TEXT,
    "consultationLayout" TEXT,
    "paediatricHistory" JSONB,
    "referringClinic" TEXT,
    "historySource" TEXT,
    "isObstetric" BOOLEAN NOT NULL DEFAULT false,
    "gravida" INTEGER,
    "para" INTEGER,
    "abortions" INTEGER,
    "livingChildren" INTEGER,
    "currentPregnancyStatus" TEXT,
    "lmp" TIMESTAMP(3),
    "gestationalAge" TEXT,
    "edd" TIMESTAMP(3),
    "bookingStatus" TEXT,
    "antenatalAttendance" TEXT,
    "ultrasoundFindings" TEXT,
    "fetalMovements" TEXT,
    "rhStatus" TEXT,
    "presentingComplaints" JSONB,
    "historyOfPresentingComplaint" TEXT,
    "reducedOralIntake" BOOLEAN,
    "ableToAmbulate" BOOLEAN,
    "ableForADL" BOOLEAN,
    "missingWorkSchool" BOOLEAN,
    "bedBound" BOOLEAN,
    "recentHospitalVisit" TEXT,
    "selfMedication" TEXT,
    "herbalMedications" TEXT,
    "recentProcedures" TEXT,
    "trauma" TEXT,
    "sickContacts" TEXT,
    "travelHistory" TEXT,
    "exposureHistory" TEXT,
    "reviewOfSystems" JSONB,
    "pastMedicalHistory" JSONB,
    "pastSurgicalHistory" JSONB,
    "medicationHistory" JSONB,
    "allergyHistory" JSONB,
    "familyHistory" JSONB,
    "socialHistory" JSONB,
    "immunizationHistory" JSONB,
    "obstetricsGynHistory" JSONB,
    "generalExamination" JSONB,
    "cardiovascularExam" JSONB,
    "respiratoryExam" JSONB,
    "abdominalExam" JSONB,
    "neurologicalExam" JSONB,
    "musculoskeletalExam" JSONB,
    "skinExam" JSONB,
    "psychiatricExam" JSONB,
    "obGynExam" JSONB,
    "initialInvestigations" JSONB,
    "problemList" JSONB,
    "differentialDiagnoses" JSONB,
    "managementPlan" TEXT,
    "submittedAt" TIMESTAMP(3),
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "procedures" JSONB,
    "admissionId" TEXT,
    "consultant" TEXT,
    "fluidBalance" TEXT,
    "intervalEvents" TEXT,
    "ancServiceId" TEXT,
    "ancBundleCovered" BOOLEAN NOT NULL DEFAULT false,
    "isAncVisit" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "encounters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescriptions" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorId" TEXT,
    "status" "PrescriptionStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prescriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prescription_lines" (
    "id" TEXT NOT NULL,
    "prescriptionId" TEXT NOT NULL,
    "drugItemId" TEXT,
    "drugName" TEXT NOT NULL,
    "dose" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "duration" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "route" TEXT NOT NULL,
    "notes" TEXT,
    "dispensedQty" INTEGER NOT NULL DEFAULT 0,
    "status" "PrescriptionStatus" NOT NULL DEFAULT 'PENDING',
    "parentLineId" TEXT,
    "regimenGroupId" TEXT,
    "regimenStep" TEXT,
    "weightKgUsed" DOUBLE PRECISION,
    "doseMgPerKg" DOUBLE PRECISION,
    "doseOverrideReason" TEXT,

    CONSTRAINT "prescription_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investigations" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "orderedById" TEXT,
    "techId" TEXT,
    "status" "InvestigationStatus" NOT NULL DEFAULT 'PENDING',
    "urgency" TEXT NOT NULL DEFAULT 'ROUTINE',
    "notes" TEXT,
    "result" TEXT,
    "resultData" JSONB,
    "resultedAt" TIMESTAMP(3),
    "labResultNo" TEXT,
    "isDisputed" BOOLEAN NOT NULL DEFAULT false,
    "disputeReason" TEXT,
    "disputeReply" TEXT,
    "reviewRequested" BOOLEAN NOT NULL DEFAULT false,
    "reviewedByScientist" BOOLEAN NOT NULL DEFAULT false,
    "activityLogs" JSONB,
    "committedEarly" BOOLEAN NOT NULL DEFAULT false,
    "clinicalDetails" TEXT,
    "specimenType" TEXT,
    "specimenSource" TEXT,
    "specimenCollectedAt" TIMESTAMP(3),
    "analyticalMethod" TEXT,
    "interpretation" TEXT,
    "hasCriticalResult" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "investigations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wards" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "serviceId" TEXT,

    CONSTRAINT "wards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "beds" (
    "id" TEXT NOT NULL,
    "bedNo" TEXT NOT NULL,
    "wardId" TEXT NOT NULL,
    "status" "BedStatus" NOT NULL DEFAULT 'AVAILABLE',

    CONSTRAINT "beds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admissions" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "wardId" TEXT,
    "bedId" TEXT,
    "admittedById" TEXT,
    "status" "AdmissionStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "admissionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dischargeDate" TIMESTAMP(3),
    "dischargeSummary" TEXT,
    "admissionDiagnosis" TEXT,
    "finalDiagnosis" TEXT,
    "admissionType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "category" "ServiceCategory" NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "resultTemplate" TEXT,
    "labDiscipline" "LabDiscipline",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drug_items" (
    "id" TEXT NOT NULL,
    "sku" TEXT,
    "genericName" TEXT NOT NULL,
    "brandName" TEXT,
    "manufacturer" TEXT,
    "form" "DrugForm" NOT NULL,
    "strength" TEXT,
    "unit" TEXT NOT NULL,
    "baseUnit" TEXT,
    "conversionFactor" DOUBLE PRECISION,
    "minimumStock" INTEGER NOT NULL DEFAULT 10,
    "sellingPrice" DECIMAL(12,2),
    "category" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "requiresLoadingDose" BOOLEAN NOT NULL DEFAULT false,
    "paedDoseMgPerKg" DOUBLE PRECISION,
    "paedMaxDoseMg" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drug_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_stock" (
    "id" TEXT NOT NULL,
    "drugItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_stock" (
    "id" TEXT NOT NULL,
    "drugItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shop_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_receipts" (
    "id" TEXT NOT NULL,
    "drugItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "batchNumber" TEXT,
    "expiryDate" TIMESTAMP(3),
    "unitCost" DECIMAL(12,2),
    "supplier" TEXT,
    "receivedById" TEXT,
    "notes" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" TEXT NOT NULL,
    "drugItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "transferredById" TEXT,
    "notes" TEXT,
    "transferredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispenses" (
    "id" TEXT NOT NULL,
    "prescriptionLineId" TEXT NOT NULL,
    "dispensedById" TEXT,
    "quantity" INTEGER NOT NULL,
    "batchNumber" TEXT,
    "expiryDate" TIMESTAMP(3),
    "notes" TEXT,
    "dispensedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_alerts" (
    "id" TEXT NOT NULL,
    "drugItemId" TEXT NOT NULL,
    "alertType" "StockAlertType" NOT NULL,
    "message" TEXT NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_disposals" (
    "id" TEXT NOT NULL,
    "drugItemId" TEXT NOT NULL,
    "stockReceiptId" TEXT,
    "batchNumber" TEXT,
    "expiryDate" TIMESTAMP(3),
    "quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "disposedById" TEXT NOT NULL,
    "disposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_disposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "invoiceNo" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "totalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "netAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "balanceDue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paymentType" "PaymentType" NOT NULL,
    "notes" TEXT,
    "issuedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "isClearedForInpatient" BOOLEAN NOT NULL DEFAULT false,
    "isClearedToQueue" BOOLEAN NOT NULL DEFAULT false,
    "hasUnclearedAddition" BOOLEAN NOT NULL DEFAULT false,
    "fullyGenerated" BOOLEAN NOT NULL DEFAULT true,
    "visitId" TEXT,
    "clearedById" TEXT,
    "clearedAt" TIMESTAMP(3),

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debt_reminder_logs" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "debt_reminder_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_lines" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "serviceId" TEXT,
    "drugItemId" TEXT,
    "hmoAuthorizationId" TEXT,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "totalPrice" DECIMAL(12,2) NOT NULL,
    "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "authCode" TEXT,
    "authorizedDays" INTEGER,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "processedById" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "receiptNo" TEXT NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discount_requests" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "requestedById" TEXT,
    "approvedById" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discount_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "part_payment_requests" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "requestedById" TEXT,
    "approvedById" TEXT,
    "amountNow" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "part_payment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ward_clearance_requests" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "requestedById" TEXT,
    "approvedById" TEXT,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ward_clearance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "insurance_claims" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT,
    "insurerName" TEXT NOT NULL,
    "hmoCompanyId" TEXT,
    "monthlyClaimPeriod" TEXT,
    "claimLines" JSONB,
    "authCode" TEXT,
    "claimAmount" DECIMAL(12,2) NOT NULL,
    "amountReceived" DECIMAL(12,2),
    "status" "InsuranceClaimStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "insurance_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "insurance_claim_lines" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "invoiceLineId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "insurance_claim_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "payload" JSONB,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inpatient_vitals" (
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "temperature" DOUBLE PRECISION,
    "bloodPressureSystolic" INTEGER,
    "bloodPressureDiastolic" INTEGER,
    "pulseRate" INTEGER,
    "respiratoryRate" INTEGER,
    "spo2" DOUBLE PRECISION,
    "painScore" INTEGER,
    "gcs" INTEGER,
    "bloodGlucose" DOUBLE PRECISION,
    "oralFluid" INTEGER,
    "ivFluid" INTEGER,
    "urineOutput" INTEGER,
    "drainOutput" INTEGER,
    "bowels" TEXT,
    "fetalHeartRate" TEXT,
    "pews" JSONB,
    "pewsScore" INTEGER,
    "notes" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inpatient_vitals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medication_administrations" (
    "id" TEXT NOT NULL,
    "prescriptionLineId" TEXT NOT NULL,
    "administeredById" TEXT NOT NULL,
    "status" "AdministrationStatus" NOT NULL DEFAULT 'GIVEN',
    "notes" TEXT,
    "administeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medication_administrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hmo_companies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "whatsappNumber" TEXT,
    "contactEmail" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hmo_companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_profiles" (
    "id" TEXT NOT NULL,
    "familyName" TEXT NOT NULL,
    "contactPhone" TEXT,
    "contactEmail" TEXT,
    "creditLimit" DECIMAL(12,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accountBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,

    CONSTRAINT "family_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_transactions" (
    "id" TEXT NOT NULL,
    "familyProfileId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "type" "TransactionType" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "processedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "family_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_wallet_transactions" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "type" "TransactionType" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "processedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_wallet_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corporate_organizations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactPhone" TEXT,
    "contactEmail" TEXT,
    "creditLimit" DECIMAL(12,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "invoiceFormat" TEXT NOT NULL DEFAULT 'STANDARD',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "accountBalance" DECIMAL(12,2) NOT NULL DEFAULT 0,

    CONSTRAINT "corporate_organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corporate_transactions" (
    "id" TEXT NOT NULL,
    "corporateOrganizationId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "type" "TransactionType" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "processedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corporate_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hmo_authorizations" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "hmoCompanyId" TEXT NOT NULL,
    "membershipNo" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "rawMessage" TEXT,
    "verificationCode" TEXT,
    "serviceId" TEXT,
    "authorizedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hmo_authorizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exemption_requests" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "requestedById" TEXT,
    "approvedById" TEXT,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exemption_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requisitions" (
    "id" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "itemDescription" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "estimatedCost" DECIMAL(12,2),
    "reason" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "adminBankName" TEXT,
    "adminAccountNumber" TEXT,
    "adminAccountName" TEXT,
    "dedicatedAccountId" TEXT,
    "receiptFileUrl" TEXT,
    "receiptUploadedAt" TIMESTAMP(3),
    "receiptVerifiedAt" TIMESTAMP(3),
    "receiptVerifiedById" TEXT,
    "expenseId" TEXT,

    CONSTRAINT "purchase_requisitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dedicated_accounts" (
    "id" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dedicated_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moniepoint_transactions" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "transactionRef" TEXT NOT NULL,
    "paymentUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "familyProfileId" TEXT,
    "patientId" TEXT,

    CONSTRAINT "moniepoint_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operation_notes" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "admissionId" TEXT,
    "encounterId" TEXT,
    "surgeon" TEXT NOT NULL,
    "anaesthetist" TEXT,
    "assistant" TEXT,
    "periOperativeNurseId" TEXT,
    "preOpDiagnosis" TEXT NOT NULL,
    "postOpDiagnosis" TEXT NOT NULL,
    "procedure" TEXT NOT NULL,
    "anaesthesiaType" TEXT,
    "findings" TEXT NOT NULL,
    "procedureDetails" TEXT NOT NULL,
    "specimenSample" TEXT,
    "estimatedBloodLossMl" DOUBLE PRECISION,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operation_notes_pkey" PRIMARY KEY ("id")
);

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

-- CreateTable
CREATE TABLE "theater_rooms" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "theater_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "theater_cases" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "admissionId" TEXT,
    "theaterRoomId" TEXT,
    "procedureName" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'ELECTIVE',
    "scheduledStart" TIMESTAMP(3) NOT NULL,
    "scheduledEnd" TIMESTAMP(3),
    "status" "TheaterCaseStatus" NOT NULL DEFAULT 'SCHEDULED',
    "cancelReason" TEXT,
    "surgeonId" TEXT NOT NULL,
    "anaesthetistId" TEXT,
    "scrubNurseId" TEXT,
    "circulatingNurseId" TEXT,
    "signInData" JSONB,
    "signInConfirmedById" TEXT,
    "signInConfirmedAt" TIMESTAMP(3),
    "timeOutData" JSONB,
    "timeOutConfirmedById" TEXT,
    "timeOutConfirmedAt" TIMESTAMP(3),
    "signOutData" JSONB,
    "signOutConfirmedById" TEXT,
    "signOutConfirmedAt" TIMESTAMP(3),
    "operationNoteId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "labourRecordId" TEXT,
    "autoOrderedServiceId" TEXT,
    "billingInvoiceLineId" TEXT,

    CONSTRAINT "theater_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anaesthesia_records" (
    "id" TEXT NOT NULL,
    "theaterCaseId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "anaesthetistId" TEXT,
    "asaGrade" TEXT,
    "anaesthesiaTechnique" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "airwayDevice" TEXT,
    "airwayDetails" TEXT,
    "monitorsUsed" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "positioning" TEXT,
    "preOpAssessmentNotes" TEXT,
    "anaesthesiaStartTime" TIMESTAMP(3),
    "inductionTime" TIMESTAMP(3),
    "procedureStartTime" TIMESTAMP(3),
    "procedureEndTime" TIMESTAMP(3),
    "reversalTime" TIMESTAMP(3),
    "extubationTime" TIMESTAMP(3),
    "anaesthesiaEndTime" TIMESTAMP(3),
    "totalFluidsMl" INTEGER,
    "totalBloodLossMl" INTEGER,
    "urineOutputMl" INTEGER,
    "complications" TEXT,
    "postOpInstructions" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "anaesthesia_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anaesthesia_observations" (
    "id" TEXT NOT NULL,
    "anaesthesiaRecordId" TEXT NOT NULL,
    "observationTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT NOT NULL,
    "systolicBp" INTEGER,
    "diastolicBp" INTEGER,
    "meanArterialPressure" INTEGER,
    "pulseBpm" INTEGER,
    "spo2" DOUBLE PRECISION,
    "etco2" DOUBLE PRECISION,
    "respiratoryRate" INTEGER,
    "temperatureC" DECIMAL(4,1),
    "fio2Percent" DOUBLE PRECISION,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anaesthesia_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anaesthesia_events" (
    "id" TEXT NOT NULL,
    "anaesthesiaRecordId" TEXT NOT NULL,
    "eventTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "doseOrVolume" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anaesthesia_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorId" TEXT,
    "date" TIMESTAMP(3) NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_purchase_orders" (
    "id" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "poStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "expectedDelivery" TIMESTAMP(3),
    "totalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_purchase_order_lines" (
    "id" TEXT NOT NULL,
    "supplierPurchaseOrderId" TEXT NOT NULL,
    "drugItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCost" DECIMAL(12,2) NOT NULL,
    "totalCost" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "supplier_purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anc_bookings" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "bookingDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ancNumber" TEXT NOT NULL,
    "consultant" TEXT,
    "husbandName" TEXT,
    "husbandOccupation" TEXT,
    "husbandAddress" TEXT,
    "husbandPhone" TEXT,
    "gravida" INTEGER NOT NULL DEFAULT 1,
    "para" INTEGER NOT NULL DEFAULT 0,
    "miscarriages" INTEGER NOT NULL DEFAULT 0,
    "livingChildren" INTEGER NOT NULL DEFAULT 0,
    "lmp" TIMESTAMP(3),
    "edd" TIMESTAMP(3),
    "egaAtBooking" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "bookingOfficerId" TEXT,
    "billingPlan" "AncBillingPlan" NOT NULL DEFAULT 'PAY_AS_YOU_GO',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "anc_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anc_medical_history" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "hypertension" BOOLEAN NOT NULL DEFAULT false,
    "hypertensionDetails" TEXT,
    "chestDisease" BOOLEAN NOT NULL DEFAULT false,
    "chestDiseaseDetails" TEXT,
    "kidneyDisease" BOOLEAN NOT NULL DEFAULT false,
    "kidneyDiseaseDetails" TEXT,
    "bloodTransfusion" BOOLEAN NOT NULL DEFAULT false,
    "bloodTransfusionDetails" TEXT,
    "diabetesMellitus" BOOLEAN NOT NULL DEFAULT false,
    "diabetesMellitusDetails" TEXT,
    "asthma" BOOLEAN NOT NULL DEFAULT false,
    "asthmaDetails" TEXT,
    "epilepsy" BOOLEAN NOT NULL DEFAULT false,
    "epilepsyDetails" TEXT,
    "otherPastHistory" TEXT,
    "redFlag" TEXT,
    "fhMultiplePregnancy" BOOLEAN NOT NULL DEFAULT false,
    "fhMultipleRelation" TEXT,
    "fhDiabetes" BOOLEAN NOT NULL DEFAULT false,
    "fhDiabetesRelation" TEXT,
    "fhHypertension" BOOLEAN NOT NULL DEFAULT false,
    "fhHypertensionRelation" TEXT,
    "fhHeartDisease" BOOLEAN NOT NULL DEFAULT false,
    "fhHeartRelation" TEXT,
    "fhSickleCell" BOOLEAN NOT NULL DEFAULT false,
    "fhSickleCellRelation" TEXT,
    "fhOther" TEXT,
    "fhOtherRelation" TEXT,

    CONSTRAINT "anc_medical_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anc_previous_pregnancies" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "orderNumber" INTEGER NOT NULL,
    "outcomeType" TEXT,
    "dateOfBirth" TIMESTAMP(3),
    "durationOfPregnancy" TEXT,
    "pregnancyLabourPuerperium" TEXT,
    "modeOfDelivery" TEXT,
    "placeOfBirth" TEXT,
    "birthWeight" TEXT,
    "sex" TEXT,
    "statusOfChild" TEXT,
    "babies" JSONB,
    "managementDetails" TEXT,

    CONSTRAINT "anc_previous_pregnancies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anc_primary_assessments" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "assessmentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bleeding" TEXT,
    "vaginalDischarge" TEXT,
    "urinarySymptoms" TEXT,
    "fever" TEXT,
    "drainageOfLiquor" TEXT,
    "reducedFetalMovement" TEXT,
    "otherComplaints" TEXT,
    "generalCondition" TEXT,
    "pallor" TEXT,
    "jaundice" TEXT,
    "pedalOedema" TEXT,
    "pedalOedemaDetails" TEXT,
    "pulse" TEXT,
    "bp" TEXT,
    "temperature" TEXT,
    "respiratoryRate" TEXT,
    "heightCm" DOUBLE PRECISION,
    "weightKg" DOUBLE PRECISION,
    "bmi" DOUBLE PRECISION,
    "abdomen" TEXT,
    "fundalHeightCm" DOUBLE PRECISION,
    "noOfFetuses" INTEGER DEFAULT 1,
    "lie" TEXT,
    "presentation" TEXT,
    "presentationOther" TEXT,
    "position" TEXT,
    "descent" TEXT,
    "fetalHeartSounds" TEXT,
    "liver" TEXT,
    "spleen" TEXT,
    "kidneys" TEXT,
    "vaginalExamination" TEXT,
    "otherAbnormalities" TEXT,
    "riskAssessmentStatus" TEXT,
    "riskAssessmentComments" TEXT,
    "managementPlan" TEXT,
    "assessedById" TEXT,
    "billingEncounterId" TEXT,

    CONSTRAINT "anc_primary_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anc_followup_visits" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "visitDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "visitNumber" INTEGER NOT NULL,
    "gestationalAgeDays" INTEGER,
    "gestationalAgeByScanDays" INTEGER,
    "fundalHeightCm" DOUBLE PRECISION,
    "lie" TEXT,
    "presentationPosition" TEXT,
    "presentationOther" TEXT,
    "descent" TEXT,
    "fetalHeartSounds" TEXT,
    "bpMmhg" TEXT,
    "weightKg" DOUBLE PRECISION,
    "oedema" TEXT,
    "urineProtein" TEXT,
    "urineSugar" TEXT,
    "pcv" TEXT,
    "vaginalExamination" TEXT,
    "presentingComplaint" TEXT,
    "historyOfPresentingComplaint" TEXT,
    "managementPlan" TEXT,
    "remarks" TEXT,
    "nextAppointmentDate" TIMESTAMP(3),
    "seenById" TEXT,
    "signature" TEXT,

    CONSTRAINT "anc_followup_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anc_pelvic_assessments" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "assessmentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "promontory" TEXT,
    "sacrum" TEXT,
    "sideWalls" TEXT,
    "ischialSpines" TEXT,
    "subPubicAngle" TEXT,
    "coccyx" TEXT,
    "interTuberousDiameter" TEXT,
    "softTissues" TEXT,
    "overallAssessment" TEXT,
    "instruction" TEXT,
    "assessedByName" TEXT,
    "assessedByRank" TEXT,
    "postnatalDate" TIMESTAMP(3),
    "postnatalBp" TEXT,
    "postnatalComplaints" TEXT,
    "postnatalAbdomen" TEXT,
    "postnatalVaginalExam" TEXT,
    "postnatalPapSmear" TEXT,
    "postnatalFamilyPlanning" TEXT,
    "conditionOfMother" TEXT,
    "postnatalRemarks" TEXT,
    "postnatalManagementPlan" TEXT,
    "babySex" TEXT,
    "babyWeight" DOUBLE PRECISION,
    "babyGeneralAssessment" TEXT,
    "babyImmunization" TEXT,
    "feeding" TEXT,
    "conditionOfBaby" TEXT,
    "postnatalBillingEncounterId" TEXT,

    CONSTRAINT "anc_pelvic_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_records" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "ancBookingId" TEXT,
    "admissionId" TEXT,
    "name" VARCHAR(200) NOT NULL,
    "parity" VARCHAR(20) NOT NULL,
    "labourOnsetTime" TIMESTAMP(3) NOT NULL,
    "labourOnsetType" VARCHAR(50) NOT NULL,
    "activeLabourDiagnosisTime" TIMESTAMP(3) NOT NULL,
    "romDate" DATE,
    "romTime" TIME,
    "romType" VARCHAR(50),
    "riskFactors" TEXT,
    "guideNumber" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "deliveryTime" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "attendingMidwifeId" TEXT,
    "attendingDoctorId" TEXT,
    "wardBed" VARCHAR(50),
    "previousWardId" TEXT,
    "previousBedId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "labour_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_observations" (
    "id" TEXT NOT NULL,
    "labourRecordId" TEXT NOT NULL,
    "observationTime" TIMESTAMP(3) NOT NULL,
    "hourNumber" INTEGER NOT NULL,
    "recordedById" TEXT NOT NULL,
    "initials" VARCHAR(10) NOT NULL,
    "cervicalDilatationCm" INTEGER,
    "stage" VARCHAR(20),
    "pushingBegun" BOOLEAN,
    "fetalDescent" INTEGER,
    "fhrBaseline" INTEGER,
    "fhrDeceleration" VARCHAR(20),
    "amnioticFluid" VARCHAR(20),
    "fetalPosition" VARCHAR(20),
    "caput" VARCHAR(20),
    "moulding" VARCHAR(20),
    "contractionsPer10Min" INTEGER,
    "contractionDurationSec" INTEGER,
    "pulseBpm" INTEGER,
    "systolicBp" INTEGER,
    "diastolicBp" INTEGER,
    "temperatureC" DECIMAL(4,1),
    "urineProtein" VARCHAR(20),
    "urineAcetone" VARCHAR(20),
    "oxytocinUnitsPerLitre" INTEGER,
    "oxytocinDropsPerMin" INTEGER,
    "medicine" TEXT,
    "ivFluids" TEXT,
    "birthCompanion" VARCHAR(10),
    "painRelief" VARCHAR(10),
    "oralFluids" VARCHAR(10),
    "posture" VARCHAR(20),
    "alertsTriggered" JSONB,
    "alertActioned" BOOLEAN NOT NULL DEFAULT false,
    "alertActionNotes" TEXT,
    "alertActionedById" TEXT,
    "alertActionedAt" TIMESTAMP(3),

    CONSTRAINT "labour_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_delivery_outcome" (
    "id" TEXT NOT NULL,
    "labourRecordId" TEXT NOT NULL,
    "deliveryDatetime" TIMESTAMP(3) NOT NULL,
    "modeOfDelivery" VARCHAR(100) NOT NULL,
    "indication" TEXT,
    "deliveredById" TEXT NOT NULL,
    "secondStageDurationMin" INTEGER,
    "thirdStageManagement" TEXT,
    "placentaDeliveryTime" TIMESTAMP(3),
    "bloodLossMl" INTEGER,
    "perineum" TEXT,
    "complications" TEXT,
    "babyPatientId" TEXT,
    "babyBirthWeightG" DECIMAL(6,2),
    "babySex" VARCHAR(10),
    "babyApgar1Min" INTEGER,
    "babyApgar5Min" INTEGER,
    "babyApgar10Min" INTEGER,
    "babyResuscitation" BOOLEAN,
    "babyOutcome" VARCHAR(100) NOT NULL,
    "immediatePostnatalBp" VARCHAR(20),
    "immediatePostnatalPulse" INTEGER,
    "notes" TEXT,

    CONSTRAINT "labour_delivery_outcome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_alerts_log" (
    "id" TEXT NOT NULL,
    "labourRecordId" TEXT NOT NULL,
    "observationId" TEXT NOT NULL,
    "alertCode" VARCHAR(50) NOT NULL,
    "alertDescription" TEXT NOT NULL,
    "parameter" VARCHAR(100) NOT NULL,
    "observedValue" VARCHAR(50) NOT NULL,
    "alertThreshold" VARCHAR(100) NOT NULL,
    "triggeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "actionTaken" TEXT,
    "escalatedToDoctor" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "labour_alerts_log_pkey" PRIMARY KEY ("id")
);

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

-- CreateTable
CREATE TABLE "expenses" (
    "id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'DRAFT',
    "supplierBankCode" TEXT,
    "supplierAccountNumber" TEXT,
    "recordedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payrolls" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "monthYear" TEXT NOT NULL,
    "baseSalary" DECIMAL(12,2) NOT NULL,
    "bonuses" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "deductions" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tax" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "netPay" DECIMAL(12,2) NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "approvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payrolls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_comments" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requisition_comments" (
    "id" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requisition_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "procedure_consents" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "admissionId" TEXT,
    "encounterId" TEXT,
    "procedureName" TEXT NOT NULL,
    "procedureDetails" TEXT NOT NULL,
    "anaesthesiaTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "risksAndComplications" TEXT NOT NULL,
    "alternatives" TEXT,
    "patientName" TEXT NOT NULL,
    "relationship" TEXT,
    "witnessName" TEXT,
    "consentGiven" BOOLEAN NOT NULL DEFAULT false,
    "consentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "captureMethod" "ConsentCaptureMethod" NOT NULL DEFAULT 'UNSIGNED',
    "signatureImage" TEXT,
    "thumbprintImage" TEXT,
    "witnessSignatureImage" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "procedure_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mortality_records" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "dateOfDeath" TIMESTAMP(3) NOT NULL,
    "timeOfDeath" TEXT,
    "primaryCause" TEXT NOT NULL,
    "secondaryCause" TEXT,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mortality_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "handover_notes" (
    "id" TEXT NOT NULL,
    "shift" VARCHAR(50) NOT NULL,
    "department" VARCHAR(100) NOT NULL,
    "notes" TEXT NOT NULL,
    "submittedById" TEXT NOT NULL,
    "takenOverById" TEXT,
    "takeOverNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "handover_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_reports" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT NOT NULL,
    "department" VARCHAR(100) NOT NULL,
    "severity" VARCHAR(50) NOT NULL,
    "status" VARCHAR(50) NOT NULL DEFAULT 'OPEN',
    "reportedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "incident_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incident_responses" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "respondedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medical_reports" (
    "id" TEXT NOT NULL,
    "certificateNo" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "reportType" TEXT NOT NULL DEFAULT 'GENERAL',
    "clinicalSummary" TEXT NOT NULL,
    "diagnosis" TEXT,
    "recommendations" TEXT,
    "sickLeaveDays" INTEGER,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
    "billId" TEXT,
    "visitId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medical_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "birth_certificates" (
    "id" TEXT NOT NULL,
    "certificateNo" TEXT NOT NULL,
    "motherPatientId" TEXT,
    "childName" TEXT NOT NULL,
    "dateOfBirth" TIMESTAMP(3) NOT NULL,
    "timeOfBirth" TEXT,
    "sex" TEXT NOT NULL,
    "birthWeightKg" DOUBLE PRECISION,
    "fatherName" TEXT,
    "motherName" TEXT NOT NULL,
    "deliveryMode" TEXT,
    "placeOfBirth" TEXT NOT NULL DEFAULT 'Main Hospital Ward',
    "attendingDoctorId" TEXT,
    "issuedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "paymentStatus" TEXT NOT NULL DEFAULT 'PAID',
    "billId" TEXT,
    "visitId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "birth_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "death_certificates" (
    "id" TEXT NOT NULL,
    "certificateNo" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "dateOfDeath" TIMESTAMP(3) NOT NULL,
    "timeOfDeath" TEXT,
    "immediateCause" TEXT NOT NULL,
    "antecedentCauses" TEXT,
    "underlyingCauses" TEXT,
    "mannerOfDeath" TEXT NOT NULL DEFAULT 'NATURAL',
    "certifyingDoctorId" TEXT NOT NULL,
    "issuedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "paymentStatus" TEXT NOT NULL DEFAULT 'PAID',
    "billId" TEXT,
    "visitId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "death_certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duty_rosters" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "shift" VARCHAR(50) NOT NULL,
    "shiftHours" VARCHAR(100),
    "department" VARCHAR(100) NOT NULL,
    "date" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT,
    "remarks" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "duty_rosters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blood_units" (
    "id" TEXT NOT NULL,
    "unitNumber" TEXT NOT NULL,
    "bloodGroup" "BloodGroup" NOT NULL,
    "component" "BloodComponent" NOT NULL,
    "volumeMl" INTEGER,
    "source" TEXT,
    "collectionDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "status" "BloodUnitStatus" NOT NULL DEFAULT 'AVAILABLE',
    "screeningConfirmed" BOOLEAN NOT NULL DEFAULT true,
    "receivedById" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blood_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfusion_requests" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT,
    "admissionId" TEXT,
    "requestedById" TEXT,
    "serviceId" TEXT,
    "invoiceLineId" TEXT,
    "bloodGroup" "BloodGroup",
    "component" "BloodComponent" NOT NULL,
    "unitsRequested" INTEGER NOT NULL DEFAULT 1,
    "urgency" TEXT NOT NULL DEFAULT 'ROUTINE',
    "indication" TEXT NOT NULL,
    "status" "TransfusionRequestStatus" NOT NULL DEFAULT 'PENDING',
    "authorizedById" TEXT,
    "authorizedAt" TIMESTAMP(3),
    "authorizationNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transfusion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blood_cross_matches" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "bloodUnitId" TEXT NOT NULL,
    "performedById" TEXT,
    "result" "CrossMatchResult" NOT NULL DEFAULT 'PENDING',
    "sampleCollectedAt" TIMESTAMP(3),
    "resultAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blood_cross_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfusion_records" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "bloodUnitId" TEXT NOT NULL,
    "administeredById" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "preTransfusionVitals" JSONB,
    "monitoringVitals" JSONB,
    "reactionOccurred" BOOLEAN NOT NULL DEFAULT false,
    "reactionSeverity" "TransfusionReactionSeverity" NOT NULL DEFAULT 'NONE',
    "reactionDetails" TEXT,
    "actionTaken" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "witnessedById" TEXT,
    "witnessedAt" TIMESTAMP(3),
    "patientIdConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "unitNumberConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "compatibilityConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transfusion_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voluson_scans" (
    "id" TEXT NOT NULL,
    "patientHospitalNumber" TEXT,
    "patientName" TEXT,
    "accessionNumber" TEXT,
    "modality" TEXT NOT NULL DEFAULT 'US',
    "filename" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "isDicom" BOOLEAN NOT NULL DEFAULT false,
    "biometrics" JSONB,
    "matchedInvestigationId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voluson_scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_report_prints" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "investigationIds" TEXT[],
    "printedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lab_report_prints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "immunizations" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "vaccine" TEXT NOT NULL,
    "dose" TEXT NOT NULL,
    "givenAt" TIMESTAMP(3) NOT NULL,
    "batchNo" TEXT,
    "site" TEXT,
    "notes" TEXT,
    "givenElsewhere" BOOLEAN NOT NULL DEFAULT false,
    "givenById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "immunizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "neonatal_observations" (
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "temperature" DOUBLE PRECISION,
    "heartRate" INTEGER,
    "respiratoryRate" INTEGER,
    "spo2" DOUBLE PRECISION,
    "oxygen" TEXT,
    "bloodGlucose" DOUBLE PRECISION,
    "weightG" INTEGER,
    "feedType" TEXT,
    "feedVolumeMl" DOUBLE PRECISION,
    "ivFluidMl" DOUBLE PRECISION,
    "vomitAspirate" TEXT,
    "urine" BOOLEAN,
    "stool" TEXT,
    "jaundice" TEXT,
    "apnoea" BOOLEAN,
    "phototherapy" BOOLEAN,
    "cotOrIncubator" TEXT,
    "notes" TEXT,

    CONSTRAINT "neonatal_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bilirubin_measurements" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "admissionId" TEXT,
    "recordedById" TEXT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "valueUmolL" DOUBLE PRECISION NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'SERUM',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bilirubin_measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investigation_images" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "mimeType" TEXT,
    "dataUri" TEXT NOT NULL,
    "contentHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investigation_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fracture_records" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT,
    "admissionId" TEXT,
    "investigationId" TEXT,
    "anatomicalSite" TEXT NOT NULL,
    "fractureType" TEXT NOT NULL,
    "isOpen" BOOLEAN NOT NULL DEFAULT false,
    "isDisplaced" BOOLEAN NOT NULL DEFAULT false,
    "mechanismOfInjury" TEXT,
    "injuryDateTime" TIMESTAMP(3) NOT NULL,
    "managementType" "FractureManagementType" NOT NULL,
    "treatmentPlan" TEXT,
    "healingStatus" TEXT,
    "healingNotes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fracture_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "physio_sessions" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "admissionId" TEXT,
    "encounterId" TEXT,
    "sessionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "therapistId" TEXT NOT NULL,
    "exercisesPrescribed" TEXT NOT NULL,
    "painScore" INTEGER,
    "mobilityScore" INTEGER,
    "progressNotes" TEXT,
    "nextFollowUpDate" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "physio_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ortho_assessments" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "rangeOfMotionData" JSONB,
    "gaitDescription" TEXT,
    "jointStabilityFindings" TEXT,
    "specialTestsPerformed" TEXT,
    "findingsNotes" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ortho_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_items" (
    "id" TEXT NOT NULL,
    "sku" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "manufacturer" TEXT,
    "unit" TEXT NOT NULL,
    "minimumStock" INTEGER NOT NULL DEFAULT 5,
    "sellingPrice" DECIMAL(12,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "implant_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_stock" (
    "id" TEXT NOT NULL,
    "implantItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "implant_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_receipts" (
    "id" TEXT NOT NULL,
    "implantItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "batchNumber" TEXT,
    "expiryDate" TIMESTAMP(3),
    "unitCost" DECIMAL(12,2),
    "supplier" TEXT,
    "receivedById" TEXT,
    "notes" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "implant_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_usage_records" (
    "id" TEXT NOT NULL,
    "implantItemId" TEXT NOT NULL,
    "theaterCaseId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "lotNumber" TEXT,
    "serialNumber" TEXT,
    "size" TEXT,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "implant_usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_stock_alerts" (
    "id" TEXT NOT NULL,
    "implantItemId" TEXT NOT NULL,
    "alertType" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "implant_stock_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_staffId_key" ON "users"("staffId");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_key" ON "refresh_tokens"("token");

-- CreateIndex
CREATE UNIQUE INDEX "patients_hospitalNumber_key" ON "patients"("hospitalNumber");

-- CreateIndex
CREATE UNIQUE INDEX "vital_signs_visitId_key" ON "vital_signs"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "lab_parameters_name_key" ON "lab_parameters"("name");

-- CreateIndex
CREATE UNIQUE INDEX "antibiotics_name_key" ON "antibiotics"("name");

-- CreateIndex
CREATE UNIQUE INDEX "service_lab_parameters_serviceId_labParameterId_key" ON "service_lab_parameters"("serviceId", "labParameterId");

-- CreateIndex
CREATE UNIQUE INDEX "encounters_visitId_key" ON "encounters"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "investigations_labResultNo_key" ON "investigations"("labResultNo");

-- CreateIndex
CREATE UNIQUE INDEX "wards_name_key" ON "wards"("name");

-- CreateIndex
CREATE UNIQUE INDEX "beds_wardId_bedNo_key" ON "beds"("wardId", "bedNo");

-- CreateIndex
CREATE UNIQUE INDEX "services_name_key" ON "services"("name");

-- CreateIndex
CREATE UNIQUE INDEX "services_code_key" ON "services"("code");

-- CreateIndex
CREATE UNIQUE INDEX "drug_items_sku_key" ON "drug_items"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "store_stock_drugItemId_key" ON "store_stock"("drugItemId");

-- CreateIndex
CREATE UNIQUE INDEX "shop_stock_drugItemId_key" ON "shop_stock"("drugItemId");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_invoiceNo_key" ON "invoices"("invoiceNo");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_encounterId_key" ON "invoices"("encounterId");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_visitId_key" ON "invoices"("visitId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_receiptNo_key" ON "payments"("receiptNo");

-- CreateIndex
CREATE UNIQUE INDEX "discount_requests_invoiceId_key" ON "discount_requests"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "part_payment_requests_invoiceId_key" ON "part_payment_requests"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "ward_clearance_requests_invoiceId_key" ON "ward_clearance_requests"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "insurance_claims_invoiceId_key" ON "insurance_claims"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "insurance_claim_lines_invoiceLineId_key" ON "insurance_claim_lines"("invoiceLineId");

-- CreateIndex
CREATE INDEX "notifications_userId_isRead_createdAt_idx" ON "notifications"("userId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_createdAt_idx" ON "notifications"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "hmo_companies_name_key" ON "hmo_companies"("name");

-- CreateIndex
CREATE UNIQUE INDEX "corporate_organizations_name_key" ON "corporate_organizations"("name");

-- CreateIndex
CREATE UNIQUE INDEX "exemption_requests_invoiceId_key" ON "exemption_requests"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requisitions_expenseId_key" ON "purchase_requisitions"("expenseId");

-- CreateIndex
CREATE UNIQUE INDEX "moniepoint_transactions_transactionRef_key" ON "moniepoint_transactions"("transactionRef");

-- CreateIndex
CREATE UNIQUE INDEX "operation_notes_encounterId_key" ON "operation_notes"("encounterId");

-- CreateIndex
CREATE UNIQUE INDEX "theater_rooms_name_key" ON "theater_rooms"("name");

-- CreateIndex
CREATE UNIQUE INDEX "theater_cases_operationNoteId_key" ON "theater_cases"("operationNoteId");

-- CreateIndex
CREATE INDEX "theater_cases_labourRecordId_idx" ON "theater_cases"("labourRecordId");

-- CreateIndex
CREATE UNIQUE INDEX "anaesthesia_records_theaterCaseId_key" ON "anaesthesia_records"("theaterCaseId");

-- CreateIndex
CREATE UNIQUE INDEX "anc_bookings_ancNumber_key" ON "anc_bookings"("ancNumber");

-- CreateIndex
CREATE UNIQUE INDEX "anc_medical_history_bookingId_key" ON "anc_medical_history"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "anc_primary_assessments_bookingId_key" ON "anc_primary_assessments"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "anc_pelvic_assessments_bookingId_key" ON "anc_pelvic_assessments"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "labour_delivery_outcome_babyPatientId_key" ON "labour_delivery_outcome"("babyPatientId");

-- CreateIndex
CREATE UNIQUE INDEX "payrolls_userId_monthYear_key" ON "payrolls"("userId", "monthYear");

-- CreateIndex
CREATE UNIQUE INDEX "AppSetting_key_key" ON "AppSetting"("key");

-- CreateIndex
CREATE UNIQUE INDEX "mortality_records_patientId_key" ON "mortality_records"("patientId");

-- CreateIndex
CREATE UNIQUE INDEX "medical_reports_certificateNo_key" ON "medical_reports"("certificateNo");

-- CreateIndex
CREATE UNIQUE INDEX "birth_certificates_certificateNo_key" ON "birth_certificates"("certificateNo");

-- CreateIndex
CREATE UNIQUE INDEX "death_certificates_certificateNo_key" ON "death_certificates"("certificateNo");

-- CreateIndex
CREATE UNIQUE INDEX "duty_rosters_userId_date_key" ON "duty_rosters"("userId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "blood_units_unitNumber_key" ON "blood_units"("unitNumber");

-- CreateIndex
CREATE UNIQUE INDEX "transfusion_requests_invoiceLineId_key" ON "transfusion_requests"("invoiceLineId");

-- CreateIndex
CREATE UNIQUE INDEX "transfusion_records_bloodUnitId_key" ON "transfusion_records"("bloodUnitId");

-- CreateIndex
CREATE INDEX "voluson_scans_receivedAt_idx" ON "voluson_scans"("receivedAt");

-- CreateIndex
CREATE INDEX "lab_report_prints_patientId_idx" ON "lab_report_prints"("patientId");

-- CreateIndex
CREATE INDEX "immunizations_patientId_idx" ON "immunizations"("patientId");

-- CreateIndex
CREATE UNIQUE INDEX "immunizations_patientId_code_key" ON "immunizations"("patientId", "code");

-- CreateIndex
CREATE INDEX "neonatal_observations_admissionId_recordedAt_idx" ON "neonatal_observations"("admissionId", "recordedAt");

-- CreateIndex
CREATE INDEX "bilirubin_measurements_patientId_measuredAt_idx" ON "bilirubin_measurements"("patientId", "measuredAt");

-- CreateIndex
CREATE INDEX "investigation_images_investigationId_idx" ON "investigation_images"("investigationId");

-- CreateIndex
CREATE UNIQUE INDEX "ortho_assessments_encounterId_key" ON "ortho_assessments"("encounterId");

-- CreateIndex
CREATE UNIQUE INDEX "implant_items_sku_key" ON "implant_items"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "implant_stock_implantItemId_key" ON "implant_stock"("implantItemId");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_guardianPatientId_fkey" FOREIGN KEY ("guardianPatientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_familyProfileId_fkey" FOREIGN KEY ("familyProfileId") REFERENCES "family_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_corporateOrganizationId_fkey" FOREIGN KEY ("corporateOrganizationId") REFERENCES "corporate_organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_hmoCompanyId_fkey" FOREIGN KEY ("hmoCompanyId") REFERENCES "hmo_companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_documents" ADD CONSTRAINT "patient_documents_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_documents" ADD CONSTRAINT "patient_documents_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_nurseId_fkey" FOREIGN KEY ("nurseId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_checkedInById_fkey" FOREIGN KEY ("checkedInById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vital_signs" ADD CONSTRAINT "vital_signs_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vital_signs" ADD CONSTRAINT "vital_signs_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_reference_ranges" ADD CONSTRAINT "lab_reference_ranges_labParameterId_fkey" FOREIGN KEY ("labParameterId") REFERENCES "lab_parameters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_lab_parameters" ADD CONSTRAINT "service_lab_parameters_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_lab_parameters" ADD CONSTRAINT "service_lab_parameters_labParameterId_fkey" FOREIGN KEY ("labParameterId") REFERENCES "lab_parameters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_ancServiceId_fkey" FOREIGN KEY ("ancServiceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_prescriptionId_fkey" FOREIGN KEY ("prescriptionId") REFERENCES "prescriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prescription_lines" ADD CONSTRAINT "prescription_lines_parentLineId_fkey" FOREIGN KEY ("parentLineId") REFERENCES "prescription_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investigations" ADD CONSTRAINT "investigations_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investigations" ADD CONSTRAINT "investigations_orderedById_fkey" FOREIGN KEY ("orderedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investigations" ADD CONSTRAINT "investigations_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investigations" ADD CONSTRAINT "investigations_techId_fkey" FOREIGN KEY ("techId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wards" ADD CONSTRAINT "wards_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beds" ADD CONSTRAINT "beds_wardId_fkey" FOREIGN KEY ("wardId") REFERENCES "wards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_admittedById_fkey" FOREIGN KEY ("admittedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_bedId_fkey" FOREIGN KEY ("bedId") REFERENCES "beds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_wardId_fkey" FOREIGN KEY ("wardId") REFERENCES "wards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_stock" ADD CONSTRAINT "store_stock_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_stock" ADD CONSTRAINT "shop_stock_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_transferredById_fkey" FOREIGN KEY ("transferredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispenses" ADD CONSTRAINT "dispenses_dispensedById_fkey" FOREIGN KEY ("dispensedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispenses" ADD CONSTRAINT "dispenses_prescriptionLineId_fkey" FOREIGN KEY ("prescriptionLineId") REFERENCES "prescription_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_disposals" ADD CONSTRAINT "stock_disposals_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_disposals" ADD CONSTRAINT "stock_disposals_disposedById_fkey" FOREIGN KEY ("disposedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_clearedById_fkey" FOREIGN KEY ("clearedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_reminder_logs" ADD CONSTRAINT "debt_reminder_logs_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_reminder_logs" ADD CONSTRAINT "debt_reminder_logs_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_hmoAuthorizationId_fkey" FOREIGN KEY ("hmoAuthorizationId") REFERENCES "hmo_authorizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_payment_requests" ADD CONSTRAINT "part_payment_requests_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_payment_requests" ADD CONSTRAINT "part_payment_requests_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_payment_requests" ADD CONSTRAINT "part_payment_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ward_clearance_requests" ADD CONSTRAINT "ward_clearance_requests_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ward_clearance_requests" ADD CONSTRAINT "ward_clearance_requests_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ward_clearance_requests" ADD CONSTRAINT "ward_clearance_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "insurance_claims" ADD CONSTRAINT "insurance_claims_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "insurance_claim_lines" ADD CONSTRAINT "insurance_claim_lines_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "insurance_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "insurance_claim_lines" ADD CONSTRAINT "insurance_claim_lines_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "invoice_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inpatient_vitals" ADD CONSTRAINT "inpatient_vitals_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inpatient_vitals" ADD CONSTRAINT "inpatient_vitals_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_administrations" ADD CONSTRAINT "medication_administrations_administeredById_fkey" FOREIGN KEY ("administeredById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medication_administrations" ADD CONSTRAINT "medication_administrations_prescriptionLineId_fkey" FOREIGN KEY ("prescriptionLineId") REFERENCES "prescription_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_transactions" ADD CONSTRAINT "family_transactions_familyProfileId_fkey" FOREIGN KEY ("familyProfileId") REFERENCES "family_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_transactions" ADD CONSTRAINT "family_transactions_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_wallet_transactions" ADD CONSTRAINT "patient_wallet_transactions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_wallet_transactions" ADD CONSTRAINT "patient_wallet_transactions_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corporate_transactions" ADD CONSTRAINT "corporate_transactions_corporateOrganizationId_fkey" FOREIGN KEY ("corporateOrganizationId") REFERENCES "corporate_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corporate_transactions" ADD CONSTRAINT "corporate_transactions_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hmo_authorizations" ADD CONSTRAINT "hmo_authorizations_hmoCompanyId_fkey" FOREIGN KEY ("hmoCompanyId") REFERENCES "hmo_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hmo_authorizations" ADD CONSTRAINT "hmo_authorizations_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exemption_requests" ADD CONSTRAINT "exemption_requests_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exemption_requests" ADD CONSTRAINT "exemption_requests_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exemption_requests" ADD CONSTRAINT "exemption_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_dedicatedAccountId_fkey" FOREIGN KEY ("dedicatedAccountId") REFERENCES "dedicated_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_receiptVerifiedById_fkey" FOREIGN KEY ("receiptVerifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moniepoint_transactions" ADD CONSTRAINT "moniepoint_transactions_familyProfileId_fkey" FOREIGN KEY ("familyProfileId") REFERENCES "family_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moniepoint_transactions" ADD CONSTRAINT "moniepoint_transactions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moniepoint_transactions" ADD CONSTRAINT "moniepoint_transactions_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_notes" ADD CONSTRAINT "operation_notes_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_notes" ADD CONSTRAINT "operation_notes_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_notes" ADD CONSTRAINT "operation_notes_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_notes" ADD CONSTRAINT "operation_notes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_notes" ADD CONSTRAINT "operation_notes_periOperativeNurseId_fkey" FOREIGN KEY ("periOperativeNurseId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_note_images" ADD CONSTRAINT "operation_note_images_operationNoteId_fkey" FOREIGN KEY ("operationNoteId") REFERENCES "operation_notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_note_images" ADD CONSTRAINT "operation_note_images_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_theaterRoomId_fkey" FOREIGN KEY ("theaterRoomId") REFERENCES "theater_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_surgeonId_fkey" FOREIGN KEY ("surgeonId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_anaesthetistId_fkey" FOREIGN KEY ("anaesthetistId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_scrubNurseId_fkey" FOREIGN KEY ("scrubNurseId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_circulatingNurseId_fkey" FOREIGN KEY ("circulatingNurseId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_signInConfirmedById_fkey" FOREIGN KEY ("signInConfirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_timeOutConfirmedById_fkey" FOREIGN KEY ("timeOutConfirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_signOutConfirmedById_fkey" FOREIGN KEY ("signOutConfirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_operationNoteId_fkey" FOREIGN KEY ("operationNoteId") REFERENCES "operation_notes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "theater_cases" ADD CONSTRAINT "theater_cases_labourRecordId_fkey" FOREIGN KEY ("labourRecordId") REFERENCES "labour_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_records" ADD CONSTRAINT "anaesthesia_records_theaterCaseId_fkey" FOREIGN KEY ("theaterCaseId") REFERENCES "theater_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_records" ADD CONSTRAINT "anaesthesia_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_records" ADD CONSTRAINT "anaesthesia_records_anaesthetistId_fkey" FOREIGN KEY ("anaesthetistId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_records" ADD CONSTRAINT "anaesthesia_records_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_observations" ADD CONSTRAINT "anaesthesia_observations_anaesthesiaRecordId_fkey" FOREIGN KEY ("anaesthesiaRecordId") REFERENCES "anaesthesia_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_observations" ADD CONSTRAINT "anaesthesia_observations_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_events" ADD CONSTRAINT "anaesthesia_events_anaesthesiaRecordId_fkey" FOREIGN KEY ("anaesthesiaRecordId") REFERENCES "anaesthesia_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_events" ADD CONSTRAINT "anaesthesia_events_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_purchase_orders" ADD CONSTRAINT "supplier_purchase_orders_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_purchase_order_lines" ADD CONSTRAINT "supplier_purchase_order_lines_supplierPurchaseOrderId_fkey" FOREIGN KEY ("supplierPurchaseOrderId") REFERENCES "supplier_purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_purchase_order_lines" ADD CONSTRAINT "supplier_purchase_order_lines_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anc_bookings" ADD CONSTRAINT "anc_bookings_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anc_medical_history" ADD CONSTRAINT "anc_medical_history_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "anc_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anc_previous_pregnancies" ADD CONSTRAINT "anc_previous_pregnancies_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "anc_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anc_primary_assessments" ADD CONSTRAINT "anc_primary_assessments_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "anc_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anc_followup_visits" ADD CONSTRAINT "anc_followup_visits_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "anc_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anc_pelvic_assessments" ADD CONSTRAINT "anc_pelvic_assessments_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "anc_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_ancBookingId_fkey" FOREIGN KEY ("ancBookingId") REFERENCES "anc_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_attendingMidwifeId_fkey" FOREIGN KEY ("attendingMidwifeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_attendingDoctorId_fkey" FOREIGN KEY ("attendingDoctorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_observations" ADD CONSTRAINT "labour_observations_labourRecordId_fkey" FOREIGN KEY ("labourRecordId") REFERENCES "labour_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_observations" ADD CONSTRAINT "labour_observations_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_delivery_outcome" ADD CONSTRAINT "labour_delivery_outcome_labourRecordId_fkey" FOREIGN KEY ("labourRecordId") REFERENCES "labour_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_delivery_outcome" ADD CONSTRAINT "labour_delivery_outcome_deliveredById_fkey" FOREIGN KEY ("deliveredById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_delivery_outcome" ADD CONSTRAINT "labour_delivery_outcome_babyPatientId_fkey" FOREIGN KEY ("babyPatientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_alerts_log" ADD CONSTRAINT "labour_alerts_log_labourRecordId_fkey" FOREIGN KEY ("labourRecordId") REFERENCES "labour_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_alerts_log" ADD CONSTRAINT "labour_alerts_log_observationId_fkey" FOREIGN KEY ("observationId") REFERENCES "labour_observations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_alerts_log" ADD CONSTRAINT "labour_alerts_log_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hmo_email_logs" ADD CONSTRAINT "hmo_email_logs_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payrolls" ADD CONSTRAINT "payrolls_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_comments" ADD CONSTRAINT "expense_comments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisition_comments" ADD CONSTRAINT "requisition_comments_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "purchase_requisitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisition_comments" ADD CONSTRAINT "requisition_comments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_consents" ADD CONSTRAINT "procedure_consents_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_consents" ADD CONSTRAINT "procedure_consents_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_consents" ADD CONSTRAINT "procedure_consents_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_consents" ADD CONSTRAINT "procedure_consents_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mortality_records" ADD CONSTRAINT "mortality_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mortality_records" ADD CONSTRAINT "mortality_records_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handover_notes" ADD CONSTRAINT "handover_notes_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handover_notes" ADD CONSTRAINT "handover_notes_takenOverById_fkey" FOREIGN KEY ("takenOverById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_reports" ADD CONSTRAINT "incident_reports_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_responses" ADD CONSTRAINT "incident_responses_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "incident_reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incident_responses" ADD CONSTRAINT "incident_responses_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medical_reports" ADD CONSTRAINT "medical_reports_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medical_reports" ADD CONSTRAINT "medical_reports_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "birth_certificates" ADD CONSTRAINT "birth_certificates_motherPatientId_fkey" FOREIGN KEY ("motherPatientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "birth_certificates" ADD CONSTRAINT "birth_certificates_attendingDoctorId_fkey" FOREIGN KEY ("attendingDoctorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "death_certificates" ADD CONSTRAINT "death_certificates_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "death_certificates" ADD CONSTRAINT "death_certificates_certifyingDoctorId_fkey" FOREIGN KEY ("certifyingDoctorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_rosters" ADD CONSTRAINT "duty_rosters_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_rosters" ADD CONSTRAINT "duty_rosters_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duty_rosters" ADD CONSTRAINT "duty_rosters_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blood_units" ADD CONSTRAINT "blood_units_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_authorizedById_fkey" FOREIGN KEY ("authorizedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "invoice_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blood_cross_matches" ADD CONSTRAINT "blood_cross_matches_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "transfusion_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blood_cross_matches" ADD CONSTRAINT "blood_cross_matches_bloodUnitId_fkey" FOREIGN KEY ("bloodUnitId") REFERENCES "blood_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blood_cross_matches" ADD CONSTRAINT "blood_cross_matches_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_records" ADD CONSTRAINT "transfusion_records_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "transfusion_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_records" ADD CONSTRAINT "transfusion_records_bloodUnitId_fkey" FOREIGN KEY ("bloodUnitId") REFERENCES "blood_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_records" ADD CONSTRAINT "transfusion_records_administeredById_fkey" FOREIGN KEY ("administeredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_records" ADD CONSTRAINT "transfusion_records_witnessedById_fkey" FOREIGN KEY ("witnessedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "immunizations" ADD CONSTRAINT "immunizations_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "immunizations" ADD CONSTRAINT "immunizations_givenById_fkey" FOREIGN KEY ("givenById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neonatal_observations" ADD CONSTRAINT "neonatal_observations_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "neonatal_observations" ADD CONSTRAINT "neonatal_observations_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bilirubin_measurements" ADD CONSTRAINT "bilirubin_measurements_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bilirubin_measurements" ADD CONSTRAINT "bilirubin_measurements_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "investigations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ortho_assessments" ADD CONSTRAINT "ortho_assessments_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ortho_assessments" ADD CONSTRAINT "ortho_assessments_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_stock" ADD CONSTRAINT "implant_stock_implantItemId_fkey" FOREIGN KEY ("implantItemId") REFERENCES "implant_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_receipts" ADD CONSTRAINT "implant_receipts_implantItemId_fkey" FOREIGN KEY ("implantItemId") REFERENCES "implant_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_receipts" ADD CONSTRAINT "implant_receipts_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_usage_records" ADD CONSTRAINT "implant_usage_records_implantItemId_fkey" FOREIGN KEY ("implantItemId") REFERENCES "implant_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_usage_records" ADD CONSTRAINT "implant_usage_records_theaterCaseId_fkey" FOREIGN KEY ("theaterCaseId") REFERENCES "theater_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_usage_records" ADD CONSTRAINT "implant_usage_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_usage_records" ADD CONSTRAINT "implant_usage_records_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_stock_alerts" ADD CONSTRAINT "implant_stock_alerts_implantItemId_fkey" FOREIGN KEY ("implantItemId") REFERENCES "implant_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

