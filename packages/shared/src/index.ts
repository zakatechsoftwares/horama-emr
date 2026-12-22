import { WHO_WFL_MALE, WHO_WFL_FEMALE, WHO_WFH_MALE, WHO_WFH_FEMALE } from "./whoGrowth";
export * from "./whoGrowth";
// ─────────────────────────────────────────────────────────────────────────────
// EMR Shared Enums & Types
// Used by both emr-backend and emr-web
// ─────────────────────────────────────────────────────────────────────────────

export enum UserRole {
  ADMIN = "ADMIN",
  DOCTOR = "DOCTOR",
  NURSE = "NURSE",
  PHARMACIST = "PHARMACIST",
  PHARMACY_TECH = "PHARMACY_TECH",
  RECEPTIONIST = "RECEPTIONIST",
  CASHIER = "CASHIER",
  ACCOUNTANT = "ACCOUNTANT",
  PROPRIETOR = "PROPRIETOR",
  LAB_TECHNICIAN = "LAB_TECHNICIAN",
  LAB_SCIENTIST = "LAB_SCIENTIST",
  RADIOLOGIST = "RADIOLOGIST",
}

export enum PaymentType {
  OUT_OF_POCKET = "OUT_OF_POCKET",
  INSURANCE = "INSURANCE",
  FAMILY_DEFERRED = "FAMILY_DEFERRED",
  FAMILY_ACCOUNT = "FAMILY_ACCOUNT",
  CORPORATE_DEFERRED = "CORPORATE_DEFERRED",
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
  PARTIAL = "PARTIAL",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED",
}

export enum McsSpecimenType {
  URINE = "Urine",
  BLOOD = "Blood",
  SPUTUM = "Sputum",
  WOUND_SWAB = "Wound Swab",
  STOOL = "Stool",
  CSF = "CSF",
  OTHER = "Other",
}

export enum SensitivityResult {
  SENSITIVE = "S",
  INTERMEDIATE = "I",
  RESISTANT = "R",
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
  PAYMENT_LINK = "PAYMENT_LINK",
  FAMILY_ACCOUNT = "FAMILY_ACCOUNT",
  PATIENT_WALLET = "PATIENT_WALLET",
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
  SUSPENSION = "SUSPENSION",
  INJECTION = "INJECTION",
  IV_FLUID = "IV_FLUID",
  CREAM = "CREAM",
  OINTMENT = "OINTMENT",
  DROPS = "DROPS",
  INHALER = "INHALER",
  SUPPOSITORY = "SUPPOSITORY",
  SACHET = "SACHET",
  PATCH = "PATCH",
  CONSUMABLE = "CONSUMABLE",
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
  LABOUR_UPDATE = "LABOUR_UPDATE",
  SYSTEM_MESSAGE = "SYSTEM_MESSAGE",
  THEATER_UPDATE = "THEATER_UPDATE",
}

export enum ServiceCategory {
  CONSULTATION = "CONSULTATION",
  PROCEDURE = "PROCEDURE",
  SURGICAL_PROCEDURE = "SURGICAL_PROCEDURE",
  LABOUR = "LABOUR",
  ULTRASOUND = "ULTRASOUND",
  AMENITY_WARD = "AMENITY_WARD",
  ANC = "ANC",
  INVESTIGATION = "INVESTIGATION",
  RADIOLOGY = "RADIOLOGY",
  LABORATORY = "LABORATORY",
  NURSING = "NURSING",
  WARD = "WARD",
  OTHER = "OTHER",
  BLOOD_BANK = "BLOOD_BANK",
  REGISTRATION = "REGISTRATION",
}

export enum LabDiscipline {
  HAEMATOLOGY = "HAEMATOLOGY",
  IMMUNOLOGY = "IMMUNOLOGY",
  CHEMICAL_PATHOLOGY = "CHEMICAL_PATHOLOGY",
  MICROBIOLOGY = "MICROBIOLOGY",
  HISTOPATHOLOGY = "HISTOPATHOLOGY",
}

// DrugItem.category values a NURSE role is permitted to prescribe (IV fluids &
// consumables/supplies only — must match the strings used in DrugItem.category).
export const NURSE_PRESCRIBABLE_DRUG_CATEGORIES = ["IV Fluid", "Consumable / Supply"];

// DrugItem.conversionFactor null/0/negative means the dispensing unit (baseUnit,
// e.g. "pack") and the atomic unit (unit, e.g. "tablet") are the same thing —
// sold individually, one pack = one unit.
export function getEffectiveConversionFactor(conversionFactor: number | null | undefined): number {
  return conversionFactor && conversionFactor > 0 ? conversionFactor : 1;
}

// How many whole dispensing-unit containers (packs/cards) are needed to cover an
// atomic-unit (tablet) quantity — always rounds up, since a pharmacist can't dispense
// a fractional pack. This is the bridge between PrescriptionLine.quantity (atomic,
// clinical need) and everything else in pharmacy — Dispense.quantity, ShopStock,
// StoreStock, and billing — which are all denominated in dispensing units (packs).
export function getPacksNeeded(atomicQuantity: number, conversionFactor: number | null | undefined): number {
  return Math.ceil(atomicQuantity / getEffectiveConversionFactor(conversionFactor));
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

export interface AncBookingDto {
  id: string;
  patientId: string;
  bookingDate: string;
  ancNumber: string;
  consultant: string | null;
  husbandName: string | null;
  husbandOccupation: string | null;
  husbandAddress: string | null;
  husbandPhone: string | null;
  gravida: number;
  para: number;
  miscarriages: number;
  livingChildren: number;
  lmp: string | null;
  edd: string | null;
  egaAtBooking: string | null;
  status: string;
  bookingOfficerId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AncMedicalHistoryDto {
  id: string;
  bookingId: string;
  hypertension: boolean;
  chestDisease: boolean;
  kidneyDisease: boolean;
  bloodTransfusion: boolean;
  diabetesMellitus: boolean;
  otherPastHistory: string | null;
  fhMultiplePregnancy: boolean;
  fhMultipleRelation: string | null;
  fhDiabetes: boolean;
  fhDiabetesRelation: string | null;
  fhHypertension: boolean;
  fhHypertensionRelation: string | null;
  fhHeartDisease: boolean;
  fhHeartRelation: string | null;
  fhSickleCell: boolean;
  fhSickleCellRelation: string | null;
  fhOther: string | null;
  fhOtherRelation: string | null;
}

export interface AncPreviousPregnancyDto {
  id: string;
  bookingId: string;
  orderNumber: number;
  outcomeType: string | null;
  dateOfBirth: string | null;
  durationOfPregnancy: string | null;
  pregnancyLabourPuerperium: string | null;
  modeOfDelivery: string | null;
  placeOfBirth: string | null;
  birthWeight: string | null;
  sex: string | null;
  statusOfChild: string | null;
  managementDetails: string | null;
}

export interface AncPrimaryAssessmentDto {
  id: string;
  bookingId: string;
  assessmentDate: string;
  bleeding: string | null;
  vaginalDischarge: string | null;
  urinarySymptoms: string | null;
  fever: string | null;
  drainageOfLiquor: string | null;
  reducedFetalMovement: string | null;
  otherComplaints: string | null;
  generalCondition: string | null;
  pallor: string | null;
  jaundice: string | null;
  pedalOedema: string | null;
  pedalOedemaDetails: string | null;
  pulse: string | null;
  bp: string | null;
  temperature: string | null;
  respiratoryRate: string | null;
  heightCm: number | null;
  weightKg: number | null;
  bmi: number | null;
  abdomen: string | null;
  fundalHeightCm: number | null;
  noOfFetuses: number | null;
  lie: string | null;
  presentation: string | null;
  presentationOther: string | null;
  position: string | null;
  descent: string | null;
  fetalHeartSounds: string | null;
  liver: string | null;
  spleen: string | null;
  kidneys: string | null;
  vaginalExamination: string | null;
  otherAbnormalities: string | null;
  riskAssessmentStatus: string | null;
  riskAssessmentComments: string | null;
  assessedById: string | null;
}

export interface AncFollowupVisitDto {
  id: string;
  bookingId: string;
  visitDate: string;
  visitNumber: number;
  gestationalAgeDays: number | null;
  fundalHeightCm: number | null;
  lie: string | null;
  presentationPosition: string | null;
  descent: string | null;
  fetalHeartSounds: string | null;
  bpMmhg: string | null;
  weightKg: number | null;
  oedema: string | null;
  urineProtein: string | null;
  urineSugar: string | null;
  pcv: string | null;
  presentingComplaint: string | null;
  historyOfPresentingComplaint: string | null;
  remarks: string | null;
  nextAppointmentDate: string | null;
  seenById: string | null;
  signature: string | null;
}

export interface AncPelvicAssessmentDto {
  id: string;
  bookingId: string;
  assessmentDate: string;
  promontory: string | null;
  sacrum: string | null;
  sideWalls: string | null;
  ischialSpines: string | null;
  subPubicAngle: string | null;
  coccyx: string | null;
  interTuberousDiameter: string | null;
  softTissues: string | null;
  overallAssessment: string | null;
  instruction: string | null;
  assessedByName: string | null;
  assessedByRank: string | null;
  postnatalDate: string | null;
  postnatalBp: string | null;
  postnatalComplaints: string | null;
  postnatalAbdomen: string | null;
  postnatalVaginalExam: string | null;
  postnatalPapSmear: string | null;
  postnatalFamilyPlanning: string | null;
  conditionOfMother: string | null;
  postnatalRemarks: string | null;
  babySex: string | null;
  babyWeight: number | null;
  babyGeneralAssessment: string | null;
  babyImmunization: string | null;
  feeding: string | null;
  conditionOfBaby: string | null;
}

export interface LabourRecordDto {
  id: string;
  patientId: string;
  ancBookingId: string | null;
  admissionId: string | null;
  name: string;
  parity: string;
  labourOnsetTime: string;
  labourOnsetType: string;
  activeLabourDiagnosisTime: string;
  romDate: string | null;
  romTime: string | null;
  romType: string | null;
  riskFactors: string | null;
  guideNumber: number;
  status: string;
  deliveryTime: string | null;
  createdById: string;
  attendingMidwifeId: string | null;
  attendingDoctorId: string | null;
  wardBed: string | null;
  createdAt: string;
  updatedAt: string;
  deliveryOutcomes?: LabourDeliveryOutcomeDto[];
}

export interface LabourObservationDto {
  id: string;
  labourRecordId: string;
  observationTime: string;
  hourNumber: number;
  recordedById: string;
  initials: string;
  cervicalDilatationCm: number | null;
  stage: string | null;
  pushingBegun: boolean | null;
  fetalDescent: number | null;
  fhrBaseline: number | null;
  fhrDeceleration: string | null;
  amnioticFluid: string | null;
  fetalPosition: string | null;
  caput: string | null;
  moulding: string | null;
  contractionsPer10Min: number | null;
  contractionDurationSec: number | null;
  pulseBpm: number | null;
  systolicBp: number | null;
  diastolicBp: number | null;
  temperatureC: number | null;
  urineProtein: string | null;
  urineAcetone: string | null;
  oxytocinUnitsPerLitre: number | null;
  oxytocinDropsPerMin: number | null;
  medicine: string | null;
  ivFluids: string | null;
  birthCompanion: string | null;
  painRelief: string | null;
  oralFluids: string | null;
  posture: string | null;
  alertsTriggered: any | null;
  alertActioned: boolean;
  alertActionNotes: string | null;
  alertActionedById: string | null;
  alertActionedAt: string | null;
}

export interface LabourDeliveryOutcomeDto {
  id: string;
  labourRecordId: string;
  deliveryDatetime: string;
  modeOfDelivery: string;
  indication: string | null;
  deliveredById: string;
  secondStageDurationMin: number | null;
  thirdStageManagement: string | null;
  placentaDeliveryTime: string | null;
  bloodLossMl: number | null;
  perineum: string | null;
  complications: string | null;
  babyPatientId: string | null;
  babyBirthWeightG: number | null;
  babySex: string | null;
  babyApgar1Min: number | null;
  babyApgar5Min: number | null;
  babyApgar10Min: number | null;
  babyResuscitation: boolean | null;
  babyOutcome: string;
  immediatePostnatalBp: string | null;
  immediatePostnatalPulse: number | null;
  notes: string | null;
}

export interface LabourAlertLogDto {
  id: string;
  labourRecordId: string;
  observationId: string;
  alertCode: string;
  alertDescription: string;
  parameter: string;
  observedValue: string;
  alertThreshold: string;
  triggeredAt: string;
  acknowledgedById: string | null;
  acknowledgedAt: string | null;
  actionTaken: string | null;
  escalatedToDoctor: boolean;
}

export interface MedicalReportDto {
  id: string;
  certificateNo: string;
  patientId: string;
  patient?: any;
  doctorId: string;
  doctor?: any;
  reportType: "GENERAL" | "FITNESS" | "SICK_LEAVE" | "INSURANCE" | "MEDICO_LEGAL";
  clinicalSummary: string;
  diagnosis?: string | null;
  recommendations?: string | null;
  sickLeaveDays?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface BirthCertificateDto {
  id: string;
  certificateNo: string;
  motherPatientId?: string | null;
  motherPatient?: any;
  childName: string;
  dateOfBirth: string;
  timeOfBirth?: string | null;
  sex: string;
  birthWeightKg?: number | null;
  fatherName?: string | null;
  motherName: string;
  deliveryMode?: string | null;
  placeOfBirth: string;
  attendingDoctorId?: string | null;
  attendingDoctor?: any;
  issuedById: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeathCertificateDto {
  id: string;
  certificateNo: string;
  patientId: string;
  patient?: any;
  dateOfDeath: string;
  timeOfDeath?: string | null;
  immediateCause: string;
  antecedentCauses?: string | null;
  underlyingCauses?: string | null;
  mannerOfDeath: "NATURAL" | "ACCIDENTAL" | "PENDING" | "OTHER";
  certifyingDoctorId: string;
  certifyingDoctor?: any;
  issuedById: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Blood Transfusion ──────────────────────────────────────────────────────

export enum BloodGroup {
  A_POSITIVE = "A_POSITIVE",
  A_NEGATIVE = "A_NEGATIVE",
  B_POSITIVE = "B_POSITIVE",
  B_NEGATIVE = "B_NEGATIVE",
  AB_POSITIVE = "AB_POSITIVE",
  AB_NEGATIVE = "AB_NEGATIVE",
  O_POSITIVE = "O_POSITIVE",
  O_NEGATIVE = "O_NEGATIVE",
}

export enum BloodComponent {
  WHOLE_BLOOD = "WHOLE_BLOOD",
  PACKED_RED_CELLS = "PACKED_RED_CELLS",
  FRESH_FROZEN_PLASMA = "FRESH_FROZEN_PLASMA",
  PLATELETS = "PLATELETS",
  CRYOPRECIPITATE = "CRYOPRECIPITATE",
}

export enum BloodUnitStatus {
  AVAILABLE = "AVAILABLE",
  RESERVED = "RESERVED",
  ISSUED = "ISSUED",
  TRANSFUSED = "TRANSFUSED",
  EXPIRED = "EXPIRED",
  DISCARDED = "DISCARDED",
}

export enum TransfusionRequestStatus {
  PENDING = "PENDING",
  CROSSMATCH_PENDING = "CROSSMATCH_PENDING",
  CROSSMATCH_COMPLETE = "CROSSMATCH_COMPLETE",
  AWAITING_AUTHORIZATION = "AWAITING_AUTHORIZATION",
  READY = "READY",
  IN_PROGRESS = "IN_PROGRESS",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED",
}

export enum CrossMatchResult {
  PENDING = "PENDING",
  COMPATIBLE = "COMPATIBLE",
  INCOMPATIBLE = "INCOMPATIBLE",
}

export enum TransfusionReactionSeverity {
  NONE = "NONE",
  MILD = "MILD",
  MODERATE = "MODERATE",
  SEVERE = "SEVERE",
}

export interface BloodUnitDto {
  id: string;
  unitNumber: string;
  bloodGroup: BloodGroup;
  component: BloodComponent;
  volumeMl?: number | null;
  source?: string | null;
  collectionDate?: string | null;
  expiryDate: string;
  status: BloodUnitStatus;
  screeningConfirmed: boolean;
  receivedById?: string | null;
  receivedBy?: { firstName: string; lastName: string } | null;
  receivedAt: string;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BloodCrossMatchDto {
  id: string;
  requestId: string;
  bloodUnitId: string;
  bloodUnit?: BloodUnitDto;
  performedById?: string | null;
  performedBy?: { firstName: string; lastName: string } | null;
  result: CrossMatchResult;
  sampleCollectedAt?: string | null;
  resultAt?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface TransfusionRecordDto {
  id: string;
  requestId: string;
  bloodUnitId: string;
  bloodUnit?: BloodUnitDto;
  administeredById?: string | null;
  administeredBy?: { firstName: string; lastName: string } | null;
  startedAt?: string | null;
  completedAt?: string | null;
  preTransfusionVitals?: Record<string, unknown> | null;
  monitoringVitals?: Array<Record<string, unknown>> | null;
  reactionOccurred: boolean;
  reactionSeverity: TransfusionReactionSeverity;
  reactionDetails?: string | null;
  actionTaken?: string | null;
  status: string;
  notes?: string | null;
  witnessedById?: string | null;
  witnessedBy?: { firstName: string; lastName: string } | null;
  witnessedAt?: string | null;
  patientIdConfirmed: boolean;
  unitNumberConfirmed: boolean;
  compatibilityConfirmed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TransfusionRequestDto {
  id: string;
  patientId: string;
  patient?: { firstName: string; lastName: string; hospitalNumber: string; gender?: string | null; dob?: string | null; bloodGroup?: BloodGroup | null };
  encounterId?: string | null;
  admissionId?: string | null;
  requestedById?: string | null;
  requestedBy?: { firstName: string; lastName: string } | null;
  authorizedById?: string | null;
  authorizedBy?: { firstName: string; lastName: string } | null;
  authorizedAt?: string | null;
  authorizationNotes?: string | null;
  serviceId?: string | null;
  service?: { id: string; name: string; price: number | string } | null;
  invoiceLineId?: string | null;
  invoiceLine?: { id: string; totalPrice: number | string; invoice: { id: string; invoiceNo: string; isClearedToQueue: boolean; isClearedForInpatient: boolean; status: string } | null } | null;
  bloodGroup?: BloodGroup | null;
  component: BloodComponent;
  unitsRequested: number;
  urgency: string;
  indication: string;
  status: TransfusionRequestStatus;
  crossMatches?: BloodCrossMatchDto[];
  transfusionRecords?: TransfusionRecordDto[];
  createdAt: string;
  updatedAt: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Paediatrics — who counts as a child, and how age is shown
// ─────────────────────────────────────────────────────────────────────────────
//
// Every patient under PAEDIATRIC_AGE_LIMIT_YEARS is a paediatric patient: their
// consultation opens in the paediatric layout (the doctor can switch to adult),
// and weight-based dosing / age-based vital-sign ranges apply. Ages are counted in
// calendar days in the hospital's time zone (West Africa Time, UTC+1), the same
// convention as the antenatal gestational-age calculations.

export const PAEDIATRIC_AGE_LIMIT_YEARS = 16;

export type AgeBand = "NEONATE" | "INFANT" | "CHILD" | "ADOLESCENT" | "ADULT";

export const AGE_BAND_LABELS: Record<AgeBand, string> = {
  NEONATE: "Newborn (0–28 days)",
  INFANT: "Infant (1–12 months)",
  CHILD: "Child (1–12 years)",
  ADOLESCENT: "Adolescent (13–15 years)",
  ADULT: "Adult",
};

const HOSPITAL_UTC_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar date (y, m, d) of a moment in the hospital's time zone. */
function hospitalDate(d: string | Date): { y: number; m: number; d: number; dayNo: number } {
  const t = new Date(d).getTime() + HOSPITAL_UTC_OFFSET_MS;
  const x = new Date(t);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate(), dayNo: Math.floor(t / DAY_MS) };
}

export interface AgeParts {
  /** Completed years / months (months = total completed months) / days since birth. */
  years: number;
  totalMonths: number;
  /** Months left over after whole years (0–11). */
  months: number;
  totalDays: number;
}

/** Exact age on a date (default today); null when there is no date of birth or it is in the future. */
export function ageParts(dob: string | Date | null | undefined, on: string | Date = new Date()): AgeParts | null {
  if (!dob) return null;
  const b = hospitalDate(dob);
  const n = hospitalDate(on);
  if (isNaN(b.dayNo) || isNaN(n.dayNo)) return null;
  const totalDays = n.dayNo - b.dayNo;
  if (totalDays < 0) return null;
  let totalMonths = (n.y - b.y) * 12 + (n.m - b.m);
  if (n.d < b.d) totalMonths -= 1;
  totalMonths = Math.max(0, totalMonths);
  return { years: Math.floor(totalMonths / 12), months: totalMonths % 12, totalMonths, totalDays };
}

/** Age band on a date; null when the date of birth is unknown. */
export function ageBand(dob: string | Date | null | undefined, on: string | Date = new Date()): AgeBand | null {
  const a = ageParts(dob, on);
  if (!a) return null;
  if (a.totalDays <= 28) return "NEONATE";
  if (a.totalMonths < 12) return "INFANT";
  if (a.years < 13) return "CHILD";
  if (a.years < PAEDIATRIC_AGE_LIMIT_YEARS) return "ADOLESCENT";
  return "ADULT";
}

/** True for a patient under PAEDIATRIC_AGE_LIMIT_YEARS (false when the date of birth is unknown). */
export function isPaediatric(dob: string | Date | null | undefined, on: string | Date = new Date()): boolean {
  const b = ageBand(dob, on);
  return !!b && b !== "ADULT";
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Age as clinicians write it: "9 days" (under 4 weeks), "5 weeks" (under 3 months),
 * "7 months" (under 2 years: "1 yr 3 mths"), "4 yrs 2 mths" (under 6), then "12 yrs".
 * Prefixed "~" when the date of birth is an estimate. "—" when unknown.
 */
export function formatAge(dob: string | Date | null | undefined, opts: { estimated?: boolean; on?: string | Date } = {}): string {
  const a = ageParts(dob, opts.on ?? new Date());
  if (!a) return "—";
  let s: string;
  if (a.totalDays < 28) s = plural(a.totalDays, "day");
  else if (a.totalMonths < 3) s = plural(Math.floor(a.totalDays / 7), "week");
  else if (a.totalMonths < 12) s = plural(a.totalMonths, "month");
  else if (a.years < 6) s = a.months ? `${a.years} yr${a.years === 1 ? "" : "s"} ${a.months} mth${a.months === 1 ? "" : "s"}` : `${a.years} yr${a.years === 1 ? "" : "s"}`;
  else s = `${a.years} yrs`;
  return opts.estimated ? `~${s}` : s;
}

/**
 * Date of birth for an estimated age ("about 4 years 6 months"), as yyyy-mm-dd:
 * today's date in the hospital's time zone, that many years and months back.
 */
export function dobFromEstimatedAge(years: number, months = 0, on: string | Date = new Date()): string {
  const n = hospitalDate(on);
  const d = new Date(Date.UTC(n.y - years, n.m - months, 1));
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(n.d, lastDay));
  return d.toISOString().slice(0, 10);
}

// ─────────────────────────────────────────────────────────────────────────────
// Vital-sign normal ranges by age, and the Paediatric Early Warning Score (PEWS)
// ─────────────────────────────────────────────────────────────────────────────
//
// Normal resting ranges follow the APLS (Advanced Paediatric Life Support) table.
// They are screening guides — the flags draw the nurse's and doctor's eye, they
// don't replace clinical judgement.

export interface VitalRange { min: number; max: number }
export interface VitalRanges {
  label: string;
  heartRate: VitalRange;
  respiratoryRate: VitalRange;
  systolicBp: VitalRange;
  temperature: VitalRange;
  /** SpO₂ at or above this is normal. */
  spo2Min: number;
}

const TEMP_RANGE: VitalRange = { min: 36.0, max: 37.5 };

/** Normal ranges for the patient's age (adult ranges from 16, or when age is unknown). */
export function vitalRangesForAge(dob: string | Date | null | undefined, on: string | Date = new Date()): VitalRanges {
  const a = ageParts(dob, on);
  const row = (label: string, hr: [number, number], rr: [number, number], sbp: [number, number]): VitalRanges => ({
    label,
    heartRate: { min: hr[0], max: hr[1] },
    respiratoryRate: { min: rr[0], max: rr[1] },
    systolicBp: { min: sbp[0], max: sbp[1] },
    temperature: TEMP_RANGE,
    spo2Min: 94,
  });
  if (!a || a.years >= PAEDIATRIC_AGE_LIMIT_YEARS) return { ...row("Adult", [60, 100], [12, 20], [90, 140]), spo2Min: 95 };
  if (a.totalDays <= 28) return row("Newborn", [110, 160], [40, 60], [60, 80]);
  if (a.totalMonths < 12) return row("Under 1 year", [110, 160], [30, 40], [70, 90]);
  if (a.years < 2) return row("1–2 years", [100, 150], [25, 35], [80, 95]);
  if (a.years < 5) return row("2–5 years", [95, 140], [25, 30], [80, 100]);
  if (a.years < 12) return row("5–12 years", [80, 120], [20, 25], [90, 110]);
  return row("12–15 years", [60, 100], [15, 20], [100, 120]);
}

export type VitalFlag = "LOW" | "HIGH";
export interface VitalsForFlags {
  temperature?: number | null;
  pulseRate?: number | null;
  respiratoryRate?: number | null;
  bloodPressureSystolic?: number | null;
  spo2?: number | null;
  muac?: number | null;
}

/** Which readings fall outside the normal range for the patient's age. */
export function vitalFlags(v: VitalsForFlags | null | undefined, dob: string | Date | null | undefined, on: string | Date = new Date()): Partial<Record<keyof VitalsForFlags, VitalFlag>> {
  const out: Partial<Record<keyof VitalsForFlags, VitalFlag>> = {};
  if (!v) return out;
  const r = vitalRangesForAge(dob, on);
  const check = (key: keyof VitalsForFlags, range: VitalRange) => {
    const x = v[key];
    if (x == null || isNaN(Number(x))) return;
    if (Number(x) < range.min) out[key] = "LOW";
    else if (Number(x) > range.max) out[key] = "HIGH";
  };
  check("temperature", r.temperature);
  check("pulseRate", r.heartRate);
  check("respiratoryRate", r.respiratoryRate);
  check("bloodPressureSystolic", r.systolicBp);
  if (v.spo2 != null && Number(v.spo2) < r.spo2Min) out.spo2 = "LOW";
  // MUAC (6–59 months): < 11.5 cm severe, 11.5–12.4 moderate acute malnutrition.
  if (v.muac != null && Number(v.muac) < 12.5) out.muac = "LOW";
  return out;
}

/** MUAC classification for children 6–59 months (WHO). */
export function muacStatus(muacCm: number | null | undefined): { level: "SAM" | "MAM" | "NORMAL"; label: string } | null {
  if (muacCm == null || isNaN(Number(muacCm))) return null;
  const m = Number(muacCm);
  if (m < 11.5) return { level: "SAM", label: "Severe acute malnutrition (MUAC < 11.5 cm)" };
  if (m < 12.5) return { level: "MAM", label: "Moderate acute malnutrition (MUAC 11.5–12.4 cm)" };
  return { level: "NORMAL", label: "Normal (MUAC ≥ 12.5 cm)" };
}

// ── Weight-for-length / weight-for-height z-score (WHO Child Growth Standards 2006) ──
export type WflLevel = "SEVERE_WASTING" | "WASTING" | "NORMAL" | "RISK_OVERWEIGHT" | "OVERWEIGHT" | "OBESE";
export interface WflResult { z: number; indicator: "WFL" | "WFH"; level: WflLevel; label: string }

/**
 * Weight-for-length (under 2 years, length 45–110 cm) or weight-for-height (2–5 years,
 * height 65–120 cm) z-score, by the WHO LMS method. Beyond ±3 SD the WHO "restricted"
 * method is used, so very low or very high weights don't give exaggerated z-scores.
 * Length is assumed measured lying under 2 years and standing from 2 years.
 * Returns null when the child is 5 or older, the sex is unknown, or the measurement
 * is outside the WHO table.
 */
export function weightForLengthZ(
  weightKg: number | string | null | undefined,
  lengthCm: number | string | null | undefined,
  sex: string | null | undefined,
  dob: string | Date | null | undefined,
  on: string | Date = new Date(),
): WflResult | null {
  const w = Number(weightKg), h = Number(lengthCm);
  if (weightKg == null || lengthCm == null || weightKg === "" || lengthCm === "" || !(w > 0) || !(h > 0)) return null;
  const age = ageParts(dob, on);
  if (!age || age.totalMonths >= 60) return null;
  const male = sex === "MALE", female = sex === "FEMALE";
  if (!male && !female) return null;
  const indicator: "WFL" | "WFH" = age.totalMonths < 24 ? "WFL" : "WFH";
  const t = indicator === "WFL" ? (male ? WHO_WFL_MALE : WHO_WFL_FEMALE) : (male ? WHO_WFH_MALE : WHO_WFH_FEMALE);
  const i = Math.round((Math.round(h * 10) / 10 - t.start) * 10);
  if (i < 0 || i >= t.M.length) return null;
  const L = t.L, M = t.M[i], S = t.S[i];
  const at = (sd: number) => M * Math.pow(1 + L * S * sd, 1 / L);
  let z = (Math.pow(w / M, L) - 1) / (L * S);
  if (z > 3) z = 3 + (w - at(3)) / (at(3) - at(2));
  else if (z < -3) z = -3 + (w - at(-3)) / (at(-2) - at(-3));
  z = Math.round(z * 100) / 100 || 0;
  const name = indicator === "WFL" ? "Weight-for-length" : "Weight-for-height";
  const level: WflLevel = z < -3 ? "SEVERE_WASTING" : z < -2 ? "WASTING" : z > 3 ? "OBESE" : z > 2 ? "OVERWEIGHT" : z > 1 ? "RISK_OVERWEIGHT" : "NORMAL";
  const words: Record<WflLevel, string> = {
    SEVERE_WASTING: "severe wasting (< −3 SD): severe acute malnutrition",
    WASTING: "wasting (−3 to −2 SD): moderate acute malnutrition",
    NORMAL: "normal",
    RISK_OVERWEIGHT: "possible risk of overweight (> +1 SD)",
    OVERWEIGHT: "overweight (> +2 SD)",
    OBESE: "obese (> +3 SD)",
  };
  const zs = `${z > 0 ? "+" : z < 0 ? "−" : ""}${Math.abs(z).toFixed(2)}`;
  return { z, indicator, level, label: `${name} z ${zs}: ${words[level]}` };
}

/** Colour for a weight-for-length result (CSS variable). */
export function wflColour(level: WflLevel | undefined | null): string {
  return level === "SEVERE_WASTING" || level === "OBESE" ? "var(--red-400)" : level === "WASTING" || level === "OVERWEIGHT" ? "var(--amber-400)" : level === "RISK_OVERWEIGHT" ? "var(--amber-300, var(--amber-400))" : "var(--green-400)";
}

// ── PEWS (Brighton Paediatric Early Warning Score) ───────────────────────────

export interface PewsOption { value: string; label: string; score: number }

export const PEWS_OPTIONS = {
  behaviour: [
    { value: "PLAYING", label: "Playing / appropriate", score: 0 },
    { value: "SLEEPING", label: "Sleeping", score: 1 },
    { value: "IRRITABLE", label: "Irritable", score: 2 },
    { value: "LETHARGIC", label: "Lethargic / confused / reduced response to pain", score: 3 },
  ],
  skinColour: [
    { value: "PINK", label: "Pink", score: 0 },
    { value: "PALE", label: "Pale", score: 1 },
    { value: "GREY", label: "Grey", score: 2 },
    { value: "MOTTLED", label: "Grey and mottled", score: 3 },
  ],
  capillaryRefill: [
    { value: "1-2", label: "1–2 seconds", score: 0 },
    { value: "3", label: "3 seconds", score: 1 },
    { value: "4", label: "4 seconds", score: 2 },
    { value: "5+", label: "5 seconds or more", score: 3 },
  ],
  respiratoryEffort: [
    { value: "NORMAL", label: "Normal, no recession", score: 0 },
    { value: "ACCESSORY", label: "Using accessory muscles", score: 1 },
    { value: "RECESSION", label: "Recession / tracheal tug", score: 2 },
    { value: "GRUNTING", label: "Sternal recession, tug or grunting", score: 3 },
  ],
  oxygen: [
    { value: "NONE", label: "Room air", score: 0 },
    { value: "LOW", label: "≥ 30% / 4 L/min", score: 1 },
    { value: "MEDIUM", label: "≥ 40% / 6 L/min", score: 2 },
    { value: "HIGH", label: "≥ 50% / 8 L/min", score: 3 },
  ],
} satisfies Record<string, PewsOption[]>;

export interface PewsInput {
  behaviour?: string | null;
  skinColour?: string | null;
  capillaryRefill?: string | null;
  respiratoryEffort?: string | null;
  oxygen?: string | null;
}

export interface PewsResult {
  behaviour: number;
  cardiovascular: number;
  respiratory: number;
  total: number;
  level: "ROUTINE" | "WATCH" | "INFORM_DOCTOR" | "URGENT";
  advice: string;
  /** True when every observation needed for a score was entered. */
  complete: boolean;
}

const optScore = (list: PewsOption[], v?: string | null) => list.find((o) => o.value === v)?.score;

/**
 * Brighton PEWS from the nurse's observations plus the heart and breathing rates
 * (compared with the normal range for the child's age):
 * - cardiovascular: worst of skin colour, capillary refill, and heart rate
 *   (≥ 20 above normal = 2; ≥ 30 above normal or below normal = 3);
 * - respiratory: worst of effort, oxygen need, and breathing rate
 *   (> 10 above normal = 1; > 20 above = 2; ≥ 5 below normal = 3).
 * Total 0–9: 0–2 routine, 3 watch closely, 4 inform the doctor, 5+ urgent review.
 */
export function calculatePews(
  input: PewsInput,
  vitals: { pulseRate?: number | null; respiratoryRate?: number | null },
  dob: string | Date | null | undefined,
  on: string | Date = new Date()
): PewsResult {
  const r = vitalRangesForAge(dob, on);
  const behaviour = optScore(PEWS_OPTIONS.behaviour, input.behaviour);
  const colour = optScore(PEWS_OPTIONS.skinColour, input.skinColour);
  const crt = optScore(PEWS_OPTIONS.capillaryRefill, input.capillaryRefill);
  const effort = optScore(PEWS_OPTIONS.respiratoryEffort, input.respiratoryEffort);
  const o2 = optScore(PEWS_OPTIONS.oxygen, input.oxygen);

  let hrScore = 0;
  const hr = vitals.pulseRate;
  if (hr != null) {
    if (hr < r.heartRate.min || hr >= r.heartRate.max + 30) hrScore = 3;
    else if (hr >= r.heartRate.max + 20) hrScore = 2;
  }
  let rrScore = 0;
  const rr = vitals.respiratoryRate;
  if (rr != null) {
    if (rr <= r.respiratoryRate.min - 5) rrScore = 3;
    else if (rr > r.respiratoryRate.max + 20) rrScore = 2;
    else if (rr > r.respiratoryRate.max + 10) rrScore = 1;
  }

  const cardiovascular = Math.max(colour ?? 0, crt ?? 0, hrScore);
  const respiratory = Math.max(effort ?? 0, o2 ?? 0, rrScore);
  const b = behaviour ?? 0;
  const total = b + cardiovascular + respiratory;
  const level: PewsResult["level"] = total >= 5 ? "URGENT" : total === 4 ? "INFORM_DOCTOR" : total === 3 ? "WATCH" : "ROUTINE";
  const advice = {
    ROUTINE: "Routine observations.",
    WATCH: "Increase observations; inform the nurse in charge.",
    INFORM_DOCTOR: "Inform the doctor; repeat observations within 1 hour.",
    URGENT: "Urgent medical review now.",
  }[level];
  const complete = [behaviour, colour, crt, effort, o2].every((x) => x !== undefined);
  return { behaviour: b, cardiovascular, respiratory, total, level, advice, complete };
}

// ─────────────────────────────────────────────────────────────────────────────
// Weight-based (paediatric) dosing
// ─────────────────────────────────────────────────────────────────────────────

/** "250mg/5ml" → { mg: 250, perMl: 5 }; "500 mg" → { mg: 500 }; "1 g" → { mg: 1000 }. */
export function parseStrengthMg(strength: string | null | undefined): { mg: number; perMl?: number } | null {
  if (!strength) return null;
  const m = strength.toLowerCase().replace(/\s+/g, "").match(/^(\d+(?:\.\d+)?)(mg|g|mcg|microgram)(?:\/(\d+(?:\.\d+)?)?ml)?/);
  if (!m) return null;
  const amount = parseFloat(m[1]);
  const mg = m[2] === "g" ? amount * 1000 : m[2] === "mcg" || m[2] === "microgram" ? amount / 1000 : amount;
  const hasPerMl = /\/(\d+(?:\.\d+)?)?ml/.test(strength.toLowerCase().replace(/\s+/g, ""));
  return hasPerMl ? { mg, perMl: m[3] ? parseFloat(m[3]) : 1 } : { mg };
}

/**
 * A prescribed dose in mg, when it can be worked out: "500 mg", "1 g", "250 mcg";
 * "5 ml" of a "250mg/5ml" liquid; "2 tablets" of a "500mg" tablet. Null otherwise.
 */
export function doseToMg(dose: string | null | undefined, strength?: string | null): number | null {
  const d = (dose || "").toLowerCase().trim();
  const m = d.match(/^(\d+(?:\.\d+)?)\s*([a-z]+)?/);
  if (!m) return null;
  const qty = parseFloat(m[1]);
  const unit = m[2] || "";
  if (unit === "mg") return qty;
  if (unit === "g") return qty * 1000;
  if (unit === "mcg" || unit === "microgram" || unit === "micrograms") return qty / 1000;
  const s = parseStrengthMg(strength);
  if (!s) return null;
  if (unit === "ml" && s.perMl) return (qty * s.mg) / s.perMl;
  if (/^(tab|tablet|tablets|tabs|cap|capsule|capsules|caps|sachet|sachets|suppositor)/.test(unit) && !s.perMl) return qty * s.mg;
  return null;
}

/** The volume (ml) of a liquid that contains `mg`, when the strength is per ml. */
export function mgToMl(mg: number, strength: string | null | undefined): number | null {
  const s = parseStrengthMg(strength);
  if (!s?.perMl || s.mg <= 0) return null;
  return (mg * s.perMl) / s.mg;
}

/** Rounds a calculated dose to something measurable: 0.5 ml for oral liquids, 0.1 ml otherwise; whole mg. */
export function roundDose(value: number, unit: "mg" | "ml", oralLiquid = true): number {
  if (unit === "ml") return oralLiquid ? Math.round(value * 2) / 2 : Math.round(value * 10) / 10;
  return value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
}

export interface PaediatricDoseCheck {
  mgPerKg: number | null;
  /** Reasons the dose needs the doctor's confirmation (empty when fine). */
  warnings: string[];
}

/**
 * Checks a child's dose against the drug's paediatric limits: above the maximum
 * single dose, or more than 25% above / less than half of the usual mg/kg dose.
 */
export function checkPaediatricDose(p: {
  doseMg: number | null;
  weightKg: number | null;
  usualMgPerKg?: number | null;
  maxDoseMg?: number | null;
}): PaediatricDoseCheck {
  const warnings: string[] = [];
  const mgPerKg = p.doseMg != null && p.weightKg ? Math.round((p.doseMg / p.weightKg) * 100) / 100 : null;
  if (p.doseMg != null && p.maxDoseMg && p.doseMg > p.maxDoseMg + 1e-9) {
    warnings.push(`Above the maximum single dose (${p.maxDoseMg} mg)`);
  }
  if (mgPerKg != null && p.usualMgPerKg) {
    if (mgPerKg > p.usualMgPerKg * 1.25) warnings.push(`${mgPerKg} mg/kg is more than the usual ${p.usualMgPerKg} mg/kg`);
    else if (mgPerKg < p.usualMgPerKg * 0.5) warnings.push(`${mgPerKg} mg/kg is less than half the usual ${p.usualMgPerKg} mg/kg`);
  }
  return { mgPerKg, warnings };
}

// ─────────────────────────────────────────────────────────────────────────────
// Immunisation — Nigerian National Programme on Immunization (NPI) routine schedule
// ─────────────────────────────────────────────────────────────────────────────
//
// Due dates are counted from the date of birth. `ageDays` is the recommended age;
// a dose given late is still recorded against the same entry. Keep this in step
// with the current NPHCDA schedule (states adding new vaccines, e.g. malaria or
// HPV, can extend the list here).

export interface VaccineDose {
  /** Stable code stored on each immunisation record. */
  code: string;
  vaccine: string;
  dose: string;
  /** Recommended age, in days from birth. */
  ageDays: number;
  /** Label for the visit the dose belongs to ("Birth", "6 weeks", ...). */
  visit: string;
  route?: string;
  /** Not given after this age (days), e.g. rotavirus; omitted when there's no limit. */
  maxAgeDays?: number;
  /** Only for girls (HPV). */
  femaleOnly?: boolean;
}

const WK = 7, MO = 30.4375;

export const NPI_SCHEDULE: VaccineDose[] = [
  { code: "BCG", vaccine: "BCG", dose: "single", ageDays: 0, visit: "Birth", route: "Intradermal, left upper arm" },
  { code: "OPV0", vaccine: "OPV", dose: "0 (birth)", ageDays: 0, visit: "Birth", route: "Oral", maxAgeDays: 14 },
  { code: "HEPB0", vaccine: "Hepatitis B", dose: "birth dose", ageDays: 0, visit: "Birth", route: "IM, thigh", maxAgeDays: 14 },
  { code: "OPV1", vaccine: "OPV", dose: "1", ageDays: 6 * WK, visit: "6 weeks", route: "Oral" },
  { code: "PENTA1", vaccine: "Pentavalent (DTP-HepB-Hib)", dose: "1", ageDays: 6 * WK, visit: "6 weeks", route: "IM, left thigh" },
  { code: "PCV1", vaccine: "Pneumococcal (PCV)", dose: "1", ageDays: 6 * WK, visit: "6 weeks", route: "IM, right thigh" },
  { code: "ROTA1", vaccine: "Rotavirus", dose: "1", ageDays: 6 * WK, visit: "6 weeks", route: "Oral", maxAgeDays: 24 * MO },
  { code: "OPV2", vaccine: "OPV", dose: "2", ageDays: 10 * WK, visit: "10 weeks", route: "Oral" },
  { code: "PENTA2", vaccine: "Pentavalent (DTP-HepB-Hib)", dose: "2", ageDays: 10 * WK, visit: "10 weeks", route: "IM, left thigh" },
  { code: "PCV2", vaccine: "Pneumococcal (PCV)", dose: "2", ageDays: 10 * WK, visit: "10 weeks", route: "IM, right thigh" },
  { code: "ROTA2", vaccine: "Rotavirus", dose: "2", ageDays: 10 * WK, visit: "10 weeks", route: "Oral", maxAgeDays: 24 * MO },
  { code: "OPV3", vaccine: "OPV", dose: "3", ageDays: 14 * WK, visit: "14 weeks", route: "Oral" },
  { code: "PENTA3", vaccine: "Pentavalent (DTP-HepB-Hib)", dose: "3", ageDays: 14 * WK, visit: "14 weeks", route: "IM, left thigh" },
  { code: "PCV3", vaccine: "Pneumococcal (PCV)", dose: "3", ageDays: 14 * WK, visit: "14 weeks", route: "IM, right thigh" },
  { code: "ROTA3", vaccine: "Rotavirus", dose: "3", ageDays: 14 * WK, visit: "14 weeks", route: "Oral", maxAgeDays: 24 * MO },
  { code: "IPV1", vaccine: "IPV (fractional)", dose: "1", ageDays: 14 * WK, visit: "14 weeks", route: "Intradermal, right upper arm" },
  { code: "VITA1", vaccine: "Vitamin A", dose: "1", ageDays: 6 * MO, visit: "6 months", route: "Oral" },
  { code: "MCV1", vaccine: "Measles", dose: "1", ageDays: 9 * MO, visit: "9 months", route: "Subcutaneous, left upper arm" },
  { code: "YF", vaccine: "Yellow fever", dose: "single", ageDays: 9 * MO, visit: "9 months", route: "Subcutaneous, right upper arm" },
  { code: "MENA", vaccine: "Meningitis A (MenAfriVac)", dose: "single", ageDays: 9 * MO, visit: "9 months", route: "IM, left thigh" },
  { code: "IPV2", vaccine: "IPV (fractional)", dose: "2", ageDays: 9 * MO, visit: "9 months", route: "Intradermal, right upper arm" },
  { code: "VITA2", vaccine: "Vitamin A", dose: "2", ageDays: 12 * MO, visit: "12 months", route: "Oral" },
  { code: "MCV2", vaccine: "Measles", dose: "2", ageDays: 15 * MO, visit: "15 months", route: "Subcutaneous, left upper arm" },
  { code: "HPV", vaccine: "HPV", dose: "single", ageDays: 9 * 365.25, visit: "9–14 years (girls)", route: "IM, upper arm", maxAgeDays: 15 * 365.25, femaleOnly: true },
];

export type VaccineStatus = "GIVEN" | "OVERDUE" | "DUE" | "UPCOMING" | "MISSED_WINDOW";

export interface ImmunisationEntry extends VaccineDose {
  dueDate: string; // yyyy-mm-dd
  status: VaccineStatus;
  givenAt?: string | null;
}

/**
 * The child's schedule with each dose's due date and status: GIVEN (recorded),
 * DUE (due date today or within the past 2 weeks), OVERDUE (more than 2 weeks
 * late), UPCOMING, or MISSED_WINDOW (past its age limit, e.g. rotavirus after 24
 * months). Girls-only doses are left out for boys.
 */
export function immunisationSchedule(
  dob: string | Date | null | undefined,
  gender: string | null | undefined,
  given: { code: string; givenAt: string | Date }[],
  on: string | Date = new Date()
): ImmunisationEntry[] {
  const birth = hospitalDate(dob ?? on);
  const today = hospitalDate(on).dayNo;
  const ageDays = dob ? today - birth.dayNo : 0;
  const givenBy = new Map(given.map((g) => [g.code, g.givenAt]));
  return NPI_SCHEDULE.filter((d) => !d.femaleOnly || gender === "FEMALE").map((d) => {
    const dueDay = birth.dayNo + Math.round(d.ageDays);
    const dueDate = new Date(dueDay * DAY_MS).toISOString().slice(0, 10);
    const g = givenBy.get(d.code);
    let status: VaccineStatus;
    if (g) status = "GIVEN";
    else if (d.maxAgeDays != null && ageDays > d.maxAgeDays) status = "MISSED_WINDOW";
    else if (today < dueDay) status = "UPCOMING";
    else if (today - dueDay > 14) status = "OVERDUE";
    else status = "DUE";
    return { ...d, dueDate, status, givenAt: g ? new Date(g).toISOString() : null };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Children's IV fluids
// ─────────────────────────────────────────────────────────────────────────────
//
// Calculation aids only — the prescriber chooses the fluid and checks the plan
// (e.g. restrict to 2/3 maintenance in meningitis, raised ICP or SIADH risk).

/** Holliday–Segar maintenance: 100 ml/kg/day for the first 10 kg, 50 for the next 10, 20 above. */
export function hollidaySegarMlPerDay(weightKg: number): number {
  if (!(weightKg > 0)) return 0;
  const first = Math.min(weightKg, 10) * 100;
  const second = Math.min(Math.max(weightKg - 10, 0), 10) * 50;
  const rest = Math.max(weightKg - 20, 0) * 20;
  return first + second + rest;
}

/**
 * Term newborn maintenance by day of life (day 1 = first 24 h): 60, 80, 100, 120,
 * then 150 ml/kg/day from day 5 (WHO / NICE NG29 starting volumes).
 */
export function neonatalMlPerKgPerDay(dayOfLife: number): number {
  if (dayOfLife <= 1) return 60;
  if (dayOfLife === 2) return 80;
  if (dayOfLife === 3) return 100;
  if (dayOfLife === 4) return 120;
  return 150;
}

export interface FluidPlan {
  method: "NEONATAL" | "HOLLIDAY_SEGAR";
  mlPerDay: number;
  mlPerHour: number;
  /** ml/kg/day actually used (neonatal) or equivalent (Holliday–Segar). */
  mlPerKgPerDay: number;
  /** Maintenance capped at the adult volume (2500 ml/day). */
  capped: boolean;
}

/** Maintenance fluids for a child: newborn (≤ 28 days) by day of life, otherwise Holliday–Segar. */
export function maintenanceFluids(weightKg: number, ageDays: number | null, percent = 100, mlPerKgOverride?: number | null): FluidPlan {
  let method: FluidPlan["method"] = "HOLLIDAY_SEGAR";
  let mlPerDay: number;
  if (mlPerKgOverride && mlPerKgOverride > 0) {
    method = ageDays != null && ageDays <= 28 ? "NEONATAL" : "HOLLIDAY_SEGAR";
    mlPerDay = mlPerKgOverride * weightKg;
  } else if (ageDays != null && ageDays <= 28) {
    method = "NEONATAL";
    mlPerDay = neonatalMlPerKgPerDay(ageDays + 1) * weightKg;
  } else {
    mlPerDay = hollidaySegarMlPerDay(weightKg);
  }
  mlPerDay = (mlPerDay * percent) / 100;
  const capped = mlPerDay > 2500;
  if (capped) mlPerDay = 2500;
  const round = (x: number) => Math.round(x * 10) / 10;
  return { method, mlPerDay: Math.round(mlPerDay), mlPerHour: round(mlPerDay / 24), mlPerKgPerDay: round(mlPerDay / weightKg), capped };
}

/** Deficit replacement: % dehydration × weight (kg) × 10 = ml. */
export const deficitMl = (weightKg: number, percentDehydration: number) => Math.round(weightKg * percentDehydration * 10);

/** Drops per minute for a rate in ml/h and a giving set's drop factor (drops/ml: 20 standard, 60 burette). */
export const dropsPerMinute = (mlPerHour: number, dropFactor: number) => Math.round((mlPerHour * dropFactor) / 60);

/**
 * WHO Plan C for severe dehydration: 100 ml/kg Ringer's lactate (or normal saline) —
 * 30 ml/kg then 70 ml/kg, over 1 h + 5 h for infants under 12 months, 30 min +
 * 2½ h from 12 months.
 */
export function whoPlanC(weightKg: number, ageMonths: number) {
  const infant = ageMonths < 12;
  const first = Math.round(30 * weightKg), second = Math.round(70 * weightKg);
  const firstHours = infant ? 1 : 0.5, secondHours = infant ? 5 : 2.5;
  return {
    first: { ml: first, hours: firstHours, mlPerHour: Math.round(first / firstHours) },
    second: { ml: second, hours: secondHours, mlPerHour: Math.round(second / secondHours) },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Newborn (SCBU) — jaundice thresholds and newborn alerts
// ─────────────────────────────────────────────────────────────────────────────
//
// Bilirubin treatment thresholds follow NICE CG98 (neonatal jaundice):
// - 38 weeks or more: the published phototherapy / exchange tables by age in hours;
// - under 38 weeks: phototherapy rises from 40 µmol/L at birth to (gestation × 10 − 100)
//   at 72 h, exchange from 80 µmol/L to (gestation × 10) at 72 h, flat afterwards.
// Values in µmol/L (1 mg/dL = 17.1 µmol/L).

export const BILIRUBIN_MGDL_TO_UMOL = 17.1;

const TERM_PHOTO: [number, number][] = [[0, 100], [6, 125], [12, 150], [18, 175], [24, 200], [30, 212], [36, 225], [42, 237], [48, 250], [54, 262], [60, 275], [66, 287], [72, 300], [78, 312], [84, 325], [90, 337], [96, 350]];
const TERM_EXCHANGE: [number, number][] = [[0, 100], [6, 150], [12, 200], [18, 250], [24, 300], [30, 350], [36, 400], [42, 450]];

const interp = (table: [number, number][], h: number) => {
  if (h <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (h <= table[i][0]) {
      const [h0, v0] = table[i - 1], [h1, v1] = table[i];
      return v0 + ((v1 - v0) * (h - h0)) / (h1 - h0);
    }
  }
  return table[table.length - 1][1];
};

/** Phototherapy and exchange-transfusion thresholds (µmol/L) at an age in hours. */
export function bilirubinThresholds(ageHours: number, gestationWeeks: number | null | undefined): { phototherapy: number; exchange: number } {
  const ga = gestationWeeks && gestationWeeks > 0 ? Math.floor(gestationWeeks) : 40;
  const h = Math.max(0, ageHours);
  if (ga >= 38) return { phototherapy: Math.round(interp(TERM_PHOTO, h)), exchange: Math.round(interp(TERM_EXCHANGE, h)) };
  const f = Math.min(h, 72) / 72;
  const photoEnd = ga * 10 - 100, exEnd = ga * 10;
  return { phototherapy: Math.round(40 + (photoEnd - 40) * f), exchange: Math.round(80 + (exEnd - 80) * f) };
}

export type BilirubinLevel = "BELOW" | "NEAR_PHOTOTHERAPY" | "PHOTOTHERAPY" | "EXCHANGE";

/** Where a bilirubin value sits: below, within 50 µmol/L of the phototherapy line, above it, or at/above exchange. */
export function bilirubinLevel(umolL: number, ageHours: number, gestationWeeks: number | null | undefined): BilirubinLevel {
  const t = bilirubinThresholds(ageHours, gestationWeeks);
  if (umolL >= t.exchange) return "EXCHANGE";
  if (umolL >= t.phototherapy) return "PHOTOTHERAPY";
  if (umolL >= t.phototherapy - 50) return "NEAR_PHOTOTHERAPY";
  return "BELOW";
}

/** Newborn observation alerts (term-baby thresholds). */
export function newbornAlerts(o: { temperature?: number | null; heartRate?: number | null; respiratoryRate?: number | null; spo2?: number | null; bloodGlucose?: number | null; apnoea?: boolean | null }): { level: "URGENT" | "WARNING"; text: string }[] {
  const out: { level: "URGENT" | "WARNING"; text: string }[] = [];
  const t = o.temperature;
  if (t != null) {
    if (t < 36.0) out.push({ level: "URGENT", text: `Hypothermia (${t} °C)` });
    else if (t < 36.5) out.push({ level: "WARNING", text: `Cold (${t} °C)` });
    else if (t > 37.5) out.push({ level: t >= 38 ? "URGENT" : "WARNING", text: `Fever (${t} °C)` });
  }
  if (o.heartRate != null) {
    if (o.heartRate < 100) out.push({ level: "URGENT", text: `Bradycardia (${o.heartRate}/min)` });
    else if (o.heartRate > 180) out.push({ level: "URGENT", text: `Tachycardia (${o.heartRate}/min)` });
    else if (o.heartRate > 160) out.push({ level: "WARNING", text: `Fast heart rate (${o.heartRate}/min)` });
  }
  if (o.respiratoryRate != null) {
    if (o.respiratoryRate > 60) out.push({ level: o.respiratoryRate > 70 ? "URGENT" : "WARNING", text: `Fast breathing (${o.respiratoryRate}/min)` });
    else if (o.respiratoryRate < 30) out.push({ level: "URGENT", text: `Slow breathing (${o.respiratoryRate}/min)` });
  }
  if (o.spo2 != null && o.spo2 < 92) out.push({ level: o.spo2 < 90 ? "URGENT" : "WARNING", text: `Low SpO₂ (${o.spo2}%)` });
  if (o.bloodGlucose != null) {
    if (o.bloodGlucose < 2.0) out.push({ level: "URGENT", text: `Hypoglycaemia (${o.bloodGlucose} mmol/L)` });
    else if (o.bloodGlucose < 2.6) out.push({ level: "WARNING", text: `Low glucose (${o.bloodGlucose} mmol/L)` });
  }
  if (o.apnoea) out.push({ level: "URGENT", text: "Apnoea episode" });
  return out;
}

/** Weight change since birth, % (negative = loss); a loss over 10% needs review. */
export const weightChangePercent = (birthWeightG: number, currentWeightG: number) =>
  Math.round(((currentWeightG - birthWeightG) / birthWeightG) * 1000) / 10;

// ─────────────────────────────────────────────────────────────────────────────
// MEOWS — Modified Early Obstetric Warning Score (UK CEMACH chart)
// ─────────────────────────────────────────────────────────────────────────────
//
// For women who are pregnant or up to 42 days after birth. Each reading falls in a
// normal, yellow (moderately abnormal) or red (severely abnormal) zone; ONE red or
// TWO yellows trigger an urgent obstetric review. Thresholds:
//   Resp rate   red <10 or >30        yellow 21–30
//   SpO₂        red <95%
//   Temperature red <35 or >38 °C     yellow 35–36 °C
//   Systolic BP red <90 or >160       yellow 90–100 or 150–160
//   Diastolic   red >100              yellow 90–100
//   Heart rate  red <40 or >120       yellow 40–50 or 100–120
//   Consciousness (AVPU) red P or U   yellow V
//   Pain        yellow moderate–severe (the chart's 2–3 on 0–3; ≥4 on this EMR's 0–10 scale)
// A screening aid: it draws attention, it does not replace clinical judgement.

export const MEOWS_POSTNATAL_DAYS = 42;

export const AVPU_OPTIONS = [
  { value: "A", label: "Alert" },
  { value: "V", label: "Responds to voice" },
  { value: "P", label: "Responds to pain" },
  { value: "U", label: "Unresponsive" },
] as const;
export type Avpu = (typeof AVPU_OPTIONS)[number]["value"];
export const isAvpu = (v: unknown): v is Avpu => typeof v === "string" && ["A", "V", "P", "U"].includes(v);

export interface MeowsInput {
  respiratoryRate?: number | string | null;
  spo2?: number | string | null;
  temperature?: number | string | null;
  bloodPressureSystolic?: number | string | null;
  bloodPressureDiastolic?: number | string | null;
  pulseRate?: number | string | null;
  painScore?: number | string | null; // 0–10
  avpu?: string | null;
}
export type MeowsZone = "RED" | "YELLOW";
export interface MeowsFinding { parameter: string; value: string; zone: MeowsZone }
export interface MeowsResult {
  reds: number;
  yellows: number;
  findings: MeowsFinding[];
  /** 1 red or 2+ yellows. */
  triggered: boolean;
  /** How many of the scored readings were entered. */
  recorded: number;
  level: "NORMAL" | "WATCH" | "TRIGGER";
  advice: string;
}

export function calculateMeows(v: MeowsInput | null | undefined): MeowsResult {
  const findings: MeowsFinding[] = [];
  let recorded = 0;
  const num = (x: unknown): number | null => (x === null || x === undefined || x === "" || isNaN(Number(x)) ? null : Number(x));
  const zone = (parameter: string, value: number | null, unit: string, red: (x: number) => boolean, yellow?: (x: number) => boolean) => {
    if (value === null) return;
    recorded++;
    if (red(value)) findings.push({ parameter, value: `${value}${unit}`, zone: "RED" });
    else if (yellow && yellow(value)) findings.push({ parameter, value: `${value}${unit}`, zone: "YELLOW" });
  };
  if (v) {
    zone("Respiratory rate", num(v.respiratoryRate), "/min", x => x < 10 || x > 30, x => x >= 21);
    zone("SpO₂", num(v.spo2), "%", x => x < 95);
    zone("Temperature", num(v.temperature), "°C", x => x < 35 || x > 38, x => x <= 36);
    zone("Systolic BP", num(v.bloodPressureSystolic), " mmHg", x => x < 90 || x > 160, x => x <= 100 || x >= 150);
    zone("Diastolic BP", num(v.bloodPressureDiastolic), " mmHg", x => x > 100, x => x >= 90);
    zone("Heart rate", num(v.pulseRate), "/min", x => x < 40 || x > 120, x => x <= 50 || x >= 100);
    zone("Pain score", num(v.painScore), "/10", () => false, x => x >= 4);
    if (isAvpu(v.avpu)) {
      recorded++;
      const label = AVPU_OPTIONS.find(o => o.value === v.avpu)!.label;
      if (v.avpu === "P" || v.avpu === "U") findings.push({ parameter: "Consciousness", value: label, zone: "RED" });
      else if (v.avpu === "V") findings.push({ parameter: "Consciousness", value: label, zone: "YELLOW" });
    }
  }
  const reds = findings.filter(f => f.zone === "RED").length;
  const yellows = findings.filter(f => f.zone === "YELLOW").length;
  const triggered = reds >= 1 || yellows >= 2;
  const level = triggered ? "TRIGGER" : yellows === 1 ? "WATCH" : "NORMAL";
  const advice = triggered
    ? "MEOWS trigger: urgent obstetric review"
    : yellows === 1 ? "One yellow: repeat observations and watch closely" : "No trigger";
  return { reds, yellows, findings, triggered, recorded, level, advice };
}

// ── ICU / HDU ───────────────────────────────────────────────────────────────────
// Hourly critical-care chart, daily SOFA score and the alerts that page a doctor.

export const ICU_LEVELS = ["ICU", "HDU"] as const;
export type IcuLevel = (typeof ICU_LEVELS)[number];
export const isIcuLevel = (v: unknown): v is IcuLevel => typeof v === "string" && (ICU_LEVELS as readonly string[]).includes(v);

export const ICU_OXYGEN_DEVICES = ["Room air", "Nasal cannula", "Face mask", "Non-rebreather", "High-flow nasal", "CPAP", "BiPAP", "Ventilator"] as const;
export const ICU_VENT_MODES = ["SIMV-VC", "SIMV-PC", "AC-VC", "AC-PC", "PSV", "CPAP/PS", "PRVC", "Other"] as const;

/** RASS (Richmond Agitation–Sedation Scale), +4 combative … -5 unrousable. */
export const RASS_SCALE = [
  { value: 4, label: "+4 Combative" }, { value: 3, label: "+3 Very agitated" }, { value: 2, label: "+2 Agitated" },
  { value: 1, label: "+1 Restless" }, { value: 0, label: "0 Alert and calm" }, { value: -1, label: "-1 Drowsy" },
  { value: -2, label: "-2 Light sedation" }, { value: -3, label: "-3 Moderate sedation" }, { value: -4, label: "-4 Deep sedation" },
  { value: -5, label: "-5 Unrousable" },
] as const;

/** Glasgow Coma Scale total from eye (1–4), verbal (1–5, or "T" intubated) and motor (1–6). */
export function gcsTotal(eye?: number | null, verbal?: number | string | null, motor?: number | null): { total: number | null; text: string | null } {
  const e = eye != null && eye >= 1 && eye <= 4 ? Math.round(eye) : null;
  const m = motor != null && motor >= 1 && motor <= 6 ? Math.round(motor) : null;
  const intubated = verbal === "T";
  const v = !intubated && verbal != null && verbal !== "" && Number(verbal) >= 1 && Number(verbal) <= 5 ? Math.round(Number(verbal)) : null;
  if (e == null || m == null || (v == null && !intubated)) return { total: null, text: null };
  // Intubated: verbal can't be assessed; written E?VTM? with the total of E and M plus "T".
  if (intubated) return { total: e + m + 1, text: `E${e}VTM${m} (${e + m}T)` };
  return { total: e + v! + m, text: `E${e}V${v}M${m} = ${e + v! + m}` };
}

/** Mean arterial pressure, rounded: (SBP + 2 × DBP) / 3. */
export function meanArterialPressure(sbp?: number | null, dbp?: number | null): number | null {
  if (sbp == null || dbp == null || sbp <= 0 || dbp <= 0) return null;
  return Math.round((sbp + 2 * dbp) / 3);
}

/** Cardiovascular support tiers for SOFA (vasopressor doses in µg/kg/min). */
export const SOFA_CVS_OPTIONS = [
  { value: 0, label: "MAP ≥ 70, no vasopressors" },
  { value: 1, label: "MAP < 70, no vasopressors" },
  { value: 2, label: "Dopamine ≤ 5 or any dobutamine" },
  { value: 3, label: "Dopamine > 5, or adrenaline / noradrenaline ≤ 0.1" },
  { value: 4, label: "Dopamine > 15, or adrenaline / noradrenaline > 0.1" },
] as const;

export interface SofaInput {
  pao2Fio2?: number | null;           // PaO₂ (mmHg) ÷ FiO₂ (fraction)
  respiratorySupport?: boolean | null; // ventilated / CPAP — needed for scores 3–4
  plateletsK?: number | null;         // × 10⁹/L
  bilirubinUmolL?: number | null;
  cardiovascular?: number | null;     // tier 0–4 from SOFA_CVS_OPTIONS
  gcs?: number | null;
  creatinineUmolL?: number | null;
  urineMl24h?: number | null;
}

/**
 * SOFA (Sequential Organ Failure Assessment; Vincent et al., Intensive Care Med 1996),
 * with bilirubin and creatinine in µmol/L. A component left blank scores 0 and is
 * listed in `missing`, so the total is a minimum.
 */
export function calculateSofa(i: SofaInput) {
  const missing: string[] = [];
  const has = (v: unknown, name: string) => { if (v == null || (typeof v === "number" && isNaN(v))) { missing.push(name); return false; } return true; };
  let respiratory = 0;
  if (has(i.pao2Fio2, "Respiratory (PaO₂/FiO₂)")) {
    const r = i.pao2Fio2!;
    respiratory = r < 100 && i.respiratorySupport ? 4 : r < 200 && i.respiratorySupport ? 3 : r < 300 ? 2 : r < 400 ? 1 : 0;
  }
  let coagulation = 0;
  if (has(i.plateletsK, "Platelets")) { const p = i.plateletsK!; coagulation = p < 20 ? 4 : p < 50 ? 3 : p < 100 ? 2 : p < 150 ? 1 : 0; }
  let liver = 0;
  if (has(i.bilirubinUmolL, "Bilirubin")) { const b = i.bilirubinUmolL!; liver = b >= 204 ? 4 : b >= 102 ? 3 : b >= 33 ? 2 : b >= 20 ? 1 : 0; }
  let cardiovascular = 0;
  if (has(i.cardiovascular, "Cardiovascular")) cardiovascular = Math.max(0, Math.min(4, Math.round(i.cardiovascular!)));
  let cns = 0;
  if (has(i.gcs, "GCS")) { const g = i.gcs!; cns = g < 6 ? 4 : g < 10 ? 3 : g < 13 ? 2 : g < 15 ? 1 : 0; }
  let renal = 0;
  const hasCr = i.creatinineUmolL != null, hasUo = i.urineMl24h != null;
  if (!hasCr && !hasUo) missing.push("Renal (creatinine or urine output)");
  if (hasCr) { const c = i.creatinineUmolL!; renal = c > 440 ? 4 : c >= 300 ? 3 : c >= 171 ? 2 : c >= 110 ? 1 : 0; }
  if (hasUo) { const u = i.urineMl24h!; renal = Math.max(renal, u < 200 ? 4 : u < 500 ? 3 : 0); }
  const parts = { respiratory, coagulation, liver, cardiovascular, cns, renal };
  return { ...parts, total: respiratory + coagulation + liver + cardiovascular + cns + renal, missing };
}

export interface IcuReading {
  heartRate?: number | null; bloodPressureSystolic?: number | null; bloodPressureDiastolic?: number | null;
  respiratoryRate?: number | null; spo2?: number | null; temperature?: number | null;
  gcs?: number | null; previousGcs?: number | null; urineMlPerHour?: number | null; bloodGlucose?: number | null;
}

/** Alerts from one set of ICU observations. URGENT ones page the doctors. */
export function icuAlerts(r: IcuReading): { level: "URGENT" | "WATCH"; text: string }[] {
  const out: { level: "URGENT" | "WATCH"; text: string }[] = [];
  const add = (level: "URGENT" | "WATCH", text: string) => out.push({ level, text });
  const map = meanArterialPressure(r.bloodPressureSystolic, r.bloodPressureDiastolic);
  if (map != null && map < 65) add("URGENT", `MAP ${map} mmHg (below 65)`);
  if (r.bloodPressureSystolic != null && r.bloodPressureSystolic < 90) add("URGENT", `Systolic BP ${r.bloodPressureSystolic}`);
  if (r.heartRate != null && (r.heartRate > 130 || r.heartRate < 40)) add("URGENT", `Heart rate ${r.heartRate}`);
  else if (r.heartRate != null && (r.heartRate > 110 || r.heartRate < 50)) add("WATCH", `Heart rate ${r.heartRate}`);
  if (r.spo2 != null && r.spo2 < 90) add("URGENT", `SpO₂ ${r.spo2}%`);
  else if (r.spo2 != null && r.spo2 < 94) add("WATCH", `SpO₂ ${r.spo2}%`);
  if (r.respiratoryRate != null && (r.respiratoryRate > 35 || r.respiratoryRate < 8)) add("URGENT", `Respiratory rate ${r.respiratoryRate}`);
  else if (r.respiratoryRate != null && r.respiratoryRate > 25) add("WATCH", `Respiratory rate ${r.respiratoryRate}`);
  if (r.temperature != null && (r.temperature >= 39.5 || r.temperature < 35)) add("URGENT", `Temperature ${r.temperature} °C`);
  else if (r.temperature != null && r.temperature >= 38.3) add("WATCH", `Temperature ${r.temperature} °C`);
  if (r.gcs != null && r.previousGcs != null && r.previousGcs - r.gcs >= 2) add("URGENT", `GCS fell from ${r.previousGcs} to ${r.gcs}`);
  else if (r.gcs != null && r.gcs <= 8) add("WATCH", `GCS ${r.gcs}`);
  if (r.urineMlPerHour != null && r.urineMlPerHour < 30) add("WATCH", `Urine ${r.urineMlPerHour} ml in the hour`);
  if (r.bloodGlucose != null && r.bloodGlucose < 4) add("URGENT", `Blood glucose ${r.bloodGlucose} mmol/L`);
  else if (r.bloodGlucose != null && r.bloodGlucose > 15) add("WATCH", `Blood glucose ${r.bloodGlucose} mmol/L`);
  return out;
}

/** Intake, output and balance (ml) over the observations given. */
export function fluidBalance(obs: { ivIntakeMl?: number | null; enteralIntakeMl?: number | null; oralIntakeMl?: number | null; urineMl?: number | null; drainMl?: number | null; ngMl?: number | null; otherOutputMl?: number | null }[]) {
  let intake = 0, output = 0, urine = 0;
  for (const o of obs) {
    intake += (o.ivIntakeMl || 0) + (o.enteralIntakeMl || 0) + (o.oralIntakeMl || 0);
    output += (o.urineMl || 0) + (o.drainMl || 0) + (o.ngMl || 0) + (o.otherOutputMl || 0);
    urine += o.urineMl || 0;
  }
  return { intakeMl: Math.round(intake), outputMl: Math.round(output), urineMl: Math.round(urine), balanceMl: Math.round(intake - output) };
}

// ── Dialysis ────────────────────────────────────────────────────────────────────
// Haemodialysis sessions: adequacy (URR, single-pool Kt/V), weight gain between
// sessions and the intradialytic alerts.

export const DIALYSIS_MODALITIES = ["Haemodialysis", "Peritoneal dialysis"] as const;
export const DIALYSIS_INDICATIONS = ["CKD stage 5 (ESKD)", "Acute kidney injury", "Acute on chronic kidney disease", "Poisoning / toxin removal", "Other"] as const;
export const VASCULAR_ACCESS_TYPES = ["AV fistula", "AV graft", "Tunnelled catheter", "Temporary (non-tunnelled) catheter", "PD catheter"] as const;
export const VIRAL_STATUS = ["Negative", "Positive", "Unknown"] as const;
export const DIALYSIS_ANTICOAGULATION = ["Heparin (standard)", "Low-dose heparin", "Heparin-free (saline flushes)", "LMWH", "Citrate lock"] as const;
export const DIALYSIS_COMPLICATIONS = ["Hypotension", "Cramps", "Nausea / vomiting", "Headache", "Chest pain", "Itching", "Fever / rigors", "Access bleeding", "Clotted circuit", "Arrhythmia", "Seizure"] as const;

/** Urea reduction ratio, %: (pre − post) / pre × 100. */
export function ureaReductionRatio(preUrea?: number | null, postUrea?: number | null): number | null {
  if (preUrea == null || postUrea == null || preUrea <= 0 || postUrea < 0 || postUrea >= preUrea) return null;
  return Math.round(((preUrea - postUrea) / preUrea) * 1000) / 10;
}

/**
 * Single-pool Kt/V by Daugirdas' second-generation formula:
 * −ln(R − 0.008 t) + (4 − 3.5 R) × UF / W, with R = post/pre urea, t = hours,
 * UF = litres removed, W = post-dialysis weight (kg). Units of urea cancel.
 */
export function ktvDaugirdas(preUrea?: number | null, postUrea?: number | null, hours?: number | null, ufLitres?: number | null, postWeightKg?: number | null): number | null {
  if (preUrea == null || postUrea == null || hours == null || postWeightKg == null || preUrea <= 0 || postUrea <= 0 || postUrea >= preUrea || hours <= 0 || postWeightKg <= 0) return null;
  const R = postUrea / preUrea;
  const inner = R - 0.008 * hours;
  if (inner <= 0) return null;
  const v = -Math.log(inner) + (4 - 3.5 * R) * ((ufLitres ?? 0) / postWeightKg);
  return Math.round(v * 100) / 100;
}

/** Adequacy against KDOQI minimums for thrice-weekly HD: URR ≥ 65 %, spKt/V ≥ 1.2. */
export function dialysisAdequacy(urr: number | null, ktv: number | null): "ADEQUATE" | "INADEQUATE" | null {
  if (urr == null && ktv == null) return null;
  if ((ktv != null && ktv < 1.2) || (urr != null && urr < 65)) return "INADEQUATE";
  return "ADEQUATE";
}

/** Weight gained since the last session's post weight, in kg and % of dry weight. */
export function interdialyticWeightGain(preWeightKg?: number | null, lastPostWeightKg?: number | null, dryWeightKg?: number | null) {
  if (preWeightKg == null || lastPostWeightKg == null) return null;
  const kg = Math.round((preWeightKg - lastPostWeightKg) * 10) / 10;
  const pct = dryWeightKg ? Math.round((kg / dryWeightKg) * 1000) / 10 : null;
  return { kg, percentOfDryWeight: pct, high: pct != null ? pct > 4 : kg > 3 };
}

/** Alerts during a session. URGENT ones page the doctors. */
export function dialysisAlerts(r: { systolic?: number | null; preSystolic?: number | null; pulse?: number | null; temperature?: number | null; symptoms?: string[] | null }) {
  const out: { level: "URGENT" | "WATCH"; text: string }[] = [];
  if (r.systolic != null && r.systolic < 90) out.push({ level: "URGENT", text: `Systolic BP ${r.systolic} on dialysis` });
  else if (r.systolic != null && r.preSystolic != null && r.preSystolic - r.systolic >= 30) out.push({ level: "WATCH", text: `BP fell ${r.preSystolic - r.systolic} mmHg from pre-dialysis` });
  if (r.systolic != null && r.systolic >= 200) out.push({ level: "WATCH", text: `Systolic BP ${r.systolic}` });
  if (r.pulse != null && (r.pulse > 130 || r.pulse < 45)) out.push({ level: "URGENT", text: `Pulse ${r.pulse}` });
  if (r.temperature != null && r.temperature >= 38) out.push({ level: "WATCH", text: `Temperature ${r.temperature} °C (line infection?)` });
  for (const s of r.symptoms || []) if (["Chest pain", "Seizure", "Arrhythmia"].includes(s)) out.push({ level: "URGENT", text: s });
  return out;
}

// ── Fertility clinic ────────────────────────────────────────────────────────────
// Couple work-up, semen analysis against WHO 2021 reference limits, cycle tracking
// with follicle scans (trigger readiness, multiple-pregnancy and OHSS risk).

export const FERTILITY_DIAGNOSES = ["Ovulatory (e.g. PCOS)", "Tubal factor", "Male factor", "Uterine (fibroids, adhesions)", "Endometriosis", "Diminished ovarian reserve", "Unexplained", "Other"] as const;
export const FERTILITY_CYCLE_TYPES = ["Natural / timed intercourse", "Ovulation induction", "IUI", "IVF", "ICSI", "Frozen embryo transfer"] as const;
export const FERTILITY_OUTCOMES = ["Negative pregnancy test", "Biochemical pregnancy", "Clinical pregnancy", "Miscarriage", "Ectopic pregnancy", "Cycle cancelled"] as const;
export const isIvfCycle = (t: string | null | undefined) => t === "IVF" || t === "ICSI";

/** WHO laboratory manual, 6th edition (2021): lower reference limits (5th centiles). */
export const WHO_2021_SEMEN = { volumeMl: 1.4, concentration: 16, totalCount: 39, totalMotility: 42, progressive: 30, vitality: 54, normalForms: 4, ph: 7.2 } as const;

export interface SemenInput {
  volumeMl?: number | null; concentrationMPerMl?: number | null; totalMotilityPct?: number | null; progressivePct?: number | null;
  morphologyNormalPct?: number | null; vitalityPct?: number | null; ph?: number | null; wbcMPerMl?: number | null;
}

/** Total count, findings below WHO 2021 limits and the descriptive diagnosis. */
export function classifySemen(s: SemenInput) {
  const L = WHO_2021_SEMEN;
  const totalCount = s.volumeMl != null && s.concentrationMPerMl != null ? Math.round(s.volumeMl * s.concentrationMPerMl * 10) / 10 : null;
  const findings: string[] = [];
  if (s.concentrationMPerMl === 0) {
    return { totalCount: 0, findings: ["No sperm seen"], terms: ["Azoospermia"], diagnosis: "Azoospermia", normal: false, leukocytospermia: (s.wbcMPerMl ?? 0) > 1 };
  }
  const low = (v: number | null | undefined, lim: number) => v != null && v < lim;
  if (low(s.volumeMl, L.volumeMl)) findings.push(`Volume ${s.volumeMl} ml (< ${L.volumeMl})`);
  const oligo = low(s.concentrationMPerMl, L.concentration) || low(totalCount, L.totalCount);
  if (low(s.concentrationMPerMl, L.concentration)) findings.push(`Concentration ${s.concentrationMPerMl} M/ml (< ${L.concentration})`);
  if (low(totalCount, L.totalCount)) findings.push(`Total count ${totalCount} M (< ${L.totalCount})`);
  const astheno = low(s.progressivePct, L.progressive) || low(s.totalMotilityPct, L.totalMotility);
  if (low(s.progressivePct, L.progressive)) findings.push(`Progressive motility ${s.progressivePct}% (< ${L.progressive})`);
  if (low(s.totalMotilityPct, L.totalMotility)) findings.push(`Total motility ${s.totalMotilityPct}% (< ${L.totalMotility})`);
  const terato = low(s.morphologyNormalPct, L.normalForms);
  if (terato) findings.push(`Normal forms ${s.morphologyNormalPct}% (< ${L.normalForms})`);
  if (low(s.vitalityPct, L.vitality)) findings.push(`Vitality ${s.vitalityPct}% (< ${L.vitality})`);
  if (low(s.ph, L.ph)) findings.push(`pH ${s.ph} (< ${L.ph})`);
  const leukocytospermia = s.wbcMPerMl != null && s.wbcMPerMl > 1;
  if (leukocytospermia) findings.push(`Leukocytes ${s.wbcMPerMl} M/ml (> 1)`);
  const terms: string[] = [];
  if (s.concentrationMPerMl != null && s.concentrationMPerMl < 5) terms.push("Severe oligozoospermia");
  else if (oligo) terms.push("Oligozoospermia");
  if (astheno) terms.push("Asthenozoospermia");
  if (terato) terms.push("Teratozoospermia");
  const assessed = [s.concentrationMPerMl, s.progressivePct ?? s.totalMotilityPct, s.morphologyNormalPct].every((v) => v != null);
  const diagnosis = terms.length ? (terms.length === 3 && !terms[0].startsWith("Severe") ? "Oligoasthenoteratozoospermia (OAT)" : terms.join(" + ")) : assessed ? "Normozoospermia" : "Incomplete analysis";
  return { totalCount, findings, terms, diagnosis, normal: terms.length === 0 && assessed && findings.length === 0, leukocytospermia };
}

/**
 * One follicle-tracking scan: count and leading follicle, trigger readiness and risk.
 * OI / IUI: trigger when the lead follicle is ≥ 18 mm; > 3 follicles ≥ 14 mm risks
 * multiples. IVF / ICSI: trigger when ≥ 3 follicles are ≥ 17 mm; ≥ 20 follicles ≥ 10 mm
 * (or ≥ 25 in total) flags OHSS risk.
 */
export function follicleSummary(right: number[] | null | undefined, left: number[] | null | undefined, cycleType: string | null | undefined, endometriumMm?: number | null) {
  const all = [...(right || []), ...(left || [])].filter((x) => typeof x === "number" && x > 0 && x < 60).sort((a, b) => b - a);
  const lead = all[0] ?? null;
  const atLeast = (mm: number) => all.filter((x) => x >= mm).length;
  const ivf = isIvfCycle(cycleType);
  const notes: { level: "INFO" | "WATCH" | "URGENT"; text: string }[] = [];
  let triggerReady = false;
  if (ivf) {
    triggerReady = atLeast(17) >= 3;
    if (triggerReady) notes.push({ level: "INFO", text: `${atLeast(17)} follicles ≥ 17 mm — consider trigger` });
    if (atLeast(10) >= 20 || all.length >= 25) notes.push({ level: "URGENT", text: `${atLeast(10)} follicles ≥ 10 mm — high OHSS risk (consider agonist trigger / freeze-all)` });
  } else if (cycleType) {
    triggerReady = lead != null && lead >= 18;
    if (triggerReady) notes.push({ level: "INFO", text: `Lead follicle ${lead} mm — consider trigger` });
    if (atLeast(14) > 3) notes.push({ level: "URGENT", text: `${atLeast(14)} follicles ≥ 14 mm — risk of multiple pregnancy (consider cancelling or converting)` });
    else if (atLeast(14) >= 2) notes.push({ level: "WATCH", text: `${atLeast(14)} follicles ≥ 14 mm — risk of twins${atLeast(14) === 3 ? " or triplets" : ""}; counsel` });
  }
  if (endometriumMm != null && endometriumMm < 7 && (triggerReady || lead != null && lead >= 14)) notes.push({ level: "WATCH", text: `Thin endometrium ${endometriumMm} mm` });
  return { count: all.length, lead, atLeast10: atLeast(10), atLeast14: atLeast(14), atLeast17: atLeast(17), triggerReady, notes };
}

/** Parses follicle sizes typed as "18, 16 14" → [18, 16, 14]. */
export function parseFollicles(text: string | null | undefined): number[] {
  if (!text) return [];
  return String(text).split(/[\s,;/]+/).map((x) => Number(x)).filter((x) => !isNaN(x) && x > 0 && x < 60).map((x) => Math.round(x * 10) / 10);
}

// ── ENT ─────────────────────────────────────────────────────────────────────────
// Structured ENT examination, pure-tone audiometry with the WHO 2021 hearing
// grades, tympanometry, and ENT clinic procedures.

export const AUDIO_FREQUENCIES = [250, 500, 1000, 2000, 4000, 8000] as const;
export const TYMPANOGRAM_TYPES = ["A", "As", "Ad", "B", "C"] as const;
export const ENT_PROCEDURES = [
  "Microsuction / aural toilet", "Ear syringing", "Foreign body removal — ear", "Foreign body removal — nose", "Foreign body removal — throat",
  "Nasal packing (epistaxis)", "Nasal cautery (epistaxis)", "Myringotomy / grommet insertion", "Incision and drainage — peritonsillar abscess",
  "Nasal endoscopy", "Flexible laryngoscopy", "Biopsy", "Other",
] as const;

/** WHO World Report on Hearing (2021) grades by better-ear 4-frequency average (0.5, 1, 2, 4 kHz). */
export function hearingGrade(pta: number | null): string | null {
  if (pta == null) return null;
  if (pta < 20) return "Normal";
  if (pta < 35) return "Mild";
  if (pta < 50) return "Moderate";
  if (pta < 65) return "Moderately severe";
  if (pta < 80) return "Severe";
  if (pta < 95) return "Profound";
  return "Complete";
}

type Thresholds = Partial<Record<(typeof AUDIO_FREQUENCIES)[number] | string, number | null>>;
const at = (t: Thresholds | null | undefined, f: number) => { const v = t?.[f] ?? t?.[String(f)]; return v == null || isNaN(Number(v)) ? null : Number(v); };

/** Average of 0.5, 1, 2 and 4 kHz; null unless all four are present. */
export function pureToneAverage(t: Thresholds | null | undefined): number | null {
  const v = [500, 1000, 2000, 4000].map((f) => at(t, f));
  if (v.some((x) => x == null)) return null;
  return Math.round(((v as number[]).reduce((a, b) => a + b, 0) / 4) * 10) / 10;
}

/** One ear: PTA, WHO grade and type (conductive when the mean air–bone gap ≥ 15 dB; mixed if bone is also > 20). */
export function analyseEar(air: Thresholds | null | undefined, bone: Thresholds | null | undefined) {
  const pta = pureToneAverage(air);
  const grade = hearingGrade(pta);
  const gaps = [500, 1000, 2000, 4000].map((f) => { const a = at(air, f), b = at(bone, f); return a != null && b != null ? a - b : null; }).filter((x): x is number => x != null);
  const meanGap = gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null;
  const bonePta = pureToneAverage(bone);
  let type: string | null = null;
  if (pta != null) {
    if (pta < 20) type = meanGap != null && meanGap >= 15 ? "Normal (air–bone gap present)" : "Normal";
    else if (meanGap == null) type = "Hearing loss (bone conduction not tested)";
    else if (meanGap >= 15) type = bonePta != null && bonePta > 20 ? "Mixed" : "Conductive";
    else type = "Sensorineural";
  }
  return { pta, grade, meanAirBoneGap: meanGap, type };
}

/** Both ears and the better-ear grade used for disability / hearing-aid decisions. */
export function analyseAudiogram(a: { rightAir?: Thresholds | null; rightBone?: Thresholds | null; leftAir?: Thresholds | null; leftBone?: Thresholds | null }) {
  const right = analyseEar(a.rightAir, a.rightBone), left = analyseEar(a.leftAir, a.leftBone);
  const better = right.pta != null && left.pta != null ? Math.min(right.pta, left.pta) : right.pta ?? left.pta;
  const asymmetric = right.pta != null && left.pta != null && Math.abs(right.pta - left.pta) >= 15;
  return { right, left, betterEarPta: better, betterEarGrade: hearingGrade(better), asymmetric };
}
