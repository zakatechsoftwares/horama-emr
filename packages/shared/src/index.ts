// ─────────────────────────────────────────────────────────────────────────────
// EMR Shared Enums & Types
// Used by both emr-backend and emr-web
// ─────────────────────────────────────────────────────────────────────────────

export enum UserRole {
  ADMIN = "ADMIN",
  DOCTOR = "DOCTOR",
  NURSE = "NURSE",
  PHARMACIST = "PHARMACIST",
  RECEPTIONIST = "RECEPTIONIST",
  CASHIER = "CASHIER",
  ACCOUNTANT = "ACCOUNTANT",
  PROPRIETOR = "PROPRIETOR",
  LAB_TECHNICIAN = "LAB_TECHNICIAN",
  RADIOLOGIST = "RADIOLOGIST",
}

export enum PaymentType {
  OUT_OF_POCKET = "OUT_OF_POCKET",
  INSURANCE = "INSURANCE",
  FAMILY_DEFERRED = "FAMILY_DEFERRED",
}

export enum Gender {
  MALE = "MALE",
  FEMALE = "FEMALE",
  OTHER = "OTHER",
}

export enum VisitStatus {
  WAITING_TRIAGE = "WAITING_TRIAGE",
  WAITING_DOCTOR = "WAITING_DOCTOR",
  WITH_DOCTOR = "WITH_DOCTOR",
  WAITING_RESULTS = "WAITING_RESULTS",
  WAITING_PHARMACY = "WAITING_PHARMACY",
  WAITING_PAYMENT = "WAITING_PAYMENT",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED",
}

export enum EncounterType {
  OUTPATIENT = "OUTPATIENT",
  INPATIENT = "INPATIENT",
  EMERGENCY = "EMERGENCY",
}

export enum EncounterStatus {
  DRAFT = "DRAFT",
  SUBMITTED = "SUBMITTED",
  LOCKED = "LOCKED",
}

export enum ConsultationPlace {
  CLINIC = "CLINIC",
  EMERGENCY = "EMERGENCY",
}

export enum PrescriptionStatus {
  PENDING = "PENDING",
  DISPENSED = "DISPENSED",
  PARTIAL = "PARTIAL",
  CANCELLED = "CANCELLED",
}

export enum InvestigationStatus {
  PENDING = "PENDING",
  IN_PROGRESS = "IN_PROGRESS",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED",
}

export enum AdmissionStatus {
  ACTIVE = "ACTIVE",
  DISCHARGED = "DISCHARGED",
}

export enum BedStatus {
  AVAILABLE = "AVAILABLE",
  OCCUPIED = "OCCUPIED",
  MAINTENANCE = "MAINTENANCE",
}

export enum InvoiceStatus {
  DRAFT = "DRAFT",
  ISSUED = "ISSUED",
  PARTIAL = "PARTIAL",
  PAID = "PAID",
  WAIVED = "WAIVED",
}

export enum PaymentMethod {
  CASH = "CASH",
  BANK_TRANSFER = "BANK_TRANSFER",
  POS = "POS",
  INSURANCE = "INSURANCE",
}

export enum ApprovalStatus {
  PENDING = "PENDING",
  APPROVED = "APPROVED",
  REJECTED = "REJECTED",
}

export enum InsuranceClaimStatus {
  DRAFT = "DRAFT",
  SUBMITTED = "SUBMITTED",
  ACKNOWLEDGED = "ACKNOWLEDGED",
  APPROVED = "APPROVED",
  REJECTED = "REJECTED",
  PAID = "PAID",
}

export enum DrugForm {
  TABLET = "TABLET",
  CAPSULE = "CAPSULE",
  SYRUP = "SYRUP",
  INJECTION = "INJECTION",
  CREAM = "CREAM",
  OINTMENT = "OINTMENT",
  DROPS = "DROPS",
  INHALER = "INHALER",
  SUPPOSITORY = "SUPPOSITORY",
  PATCH = "PATCH",
  OTHER = "OTHER",
}

export enum StockAlertType {
  CRITICALLY_LOW = "CRITICALLY_LOW",
  NEAR_EXPIRY = "NEAR_EXPIRY",
  FAST_MOVING = "FAST_MOVING",
  SLOW_MOVING = "SLOW_MOVING",
  EXPIRED = "EXPIRED",
}

export enum NotificationType {
  QUEUE_UPDATE = "QUEUE_UPDATE",
  PRESCRIPTION_READY = "PRESCRIPTION_READY",
  INVESTIGATION_ORDERED = "INVESTIGATION_ORDERED",
  RESULT_AVAILABLE = "RESULT_AVAILABLE",
  INVOICE_GENERATED = "INVOICE_GENERATED",
  PAYMENT_RECEIVED = "PAYMENT_RECEIVED",
  STOCK_ALERT = "STOCK_ALERT",
  APPROVAL_REQUEST = "APPROVAL_REQUEST",
  CREDIT_LIMIT_ALERT = "CREDIT_LIMIT_ALERT",
  GENERAL = "GENERAL",
}

export enum ServiceCategory {
  CONSULTATION = "CONSULTATION",
  PROCEDURE = "PROCEDURE",
  INVESTIGATION = "INVESTIGATION",
  RADIOLOGY = "RADIOLOGY",
  NURSING = "NURSING",
  WARD = "WARD",
  OTHER = "OTHER",
}

// ─────────────────────────────────────────────────────────────────────────────
// WebSocket event payload types
// ─────────────────────────────────────────────────────────────────────────────

export interface WsEvent {
  type: NotificationType;
  payload: Record<string, unknown>;
  targetRoles?: UserRole[];
  timestamp: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared DTO interfaces (used across frontend and backend)
// ─────────────────────────────────────────────────────────────────────────────

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  staffId?: string;
}

export interface PatientSummary {
  id: string;
  hospitalNumber: string;
  name: string;
  dob: string | null;
  gender: Gender | null;
  phone: string | null;
  paymentType: PaymentType;
}

export interface VitalSignsDto {
  temperature?: number;
  bloodPressureSystolic?: number;
  bloodPressureDiastolic?: number;
  pulseRate?: number;
  respiratoryRate?: number;
  spo2?: number;
  weight?: number;
  height?: number;
  bmi?: number;
  painScore?: number;
  gcs?: number;
  bloodGlucose?: number;
}

export interface PrescriptionLineDto {
  drugItemId: string;
  drugName: string;
  dose: string;
  frequency: string;
  duration: string;
  quantity: number;
  route: string;
  notes?: string;
}

export interface InvestigationOrderDto {
  serviceId: string;
  serviceName: string;
  urgency?: "ROUTINE" | "URGENT" | "STAT";
  notes?: string;
}

export enum PregnancyStatus {
  ACTIVE = "ACTIVE",
  DELIVERED = "DELIVERED",
  DISCHARGED = "DISCHARGED",
  ABORTED = "ABORTED",
}

export interface PregnancyProfileDto {
  id: string;
  patientId: string;
  gravida: number;
  para: number;
  abortions: number;
  living: number;
  lmp: string | null;
  edd: string | null;
  bloodGroup: string | null;
  rhesus: string | null;
  genotype: string | null;
  hivStatus: string | null;
  status: PregnancyStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AntenatalVisitDto {
  id: string;
  pregnancyProfileId: string;
  date: string;
  gestationalAgeWeeks: number | null;
  weight: number | null;
  bloodPressure: string | null;
  fundalHeight: number | null;
  fetalHeartRate: number | null;
  presentation: string | null;
  lie: string | null;
  urinalysis: string | null;
  hemoglobin: number | null;
  notes: string | null;
  nextAppointmentDate: string | null;
  seenById: string | null;
}

export interface DeliveryRecordDto {
  id: string;
  pregnancyProfileId: string;
  laborOnset: string | null;
  membraneRuptureTime: string | null;
  deliveryDate: string | null;
  modeOfDelivery: string | null;
  babySex: string | null;
  birthWeight: number | null;
  apgar1: number | null;
  apgar5: number | null;
  resuscitationNeeded: boolean;
  maternalComplications: string | null;
  notes: string | null;
}

export interface PostpartumVisitDto {
  id: string;
  pregnancyProfileId: string;
  date: string;
  fundus: string | null;
  lochia: string | null;
  breastfeedingStatus: string | null;
  familyPlanningDiscussed: boolean;
  notes: string | null;
}
