/**
 * Pitch-video demo seed for the "sample" deployment (Sample Specialist Hospital).
 *
 * Additive — never wipes existing data. Safe to re-run:
 *   - Catalog (settings, services, lab parameters, antibiotics, drugs, stock, wards)
 *     is upserted every run.
 *   - Demo staff and demo patients are matched by email / legacyHospitalNumber.
 *   - 45 days of clinical + billing history and the finance data are created once
 *     (tracked in the PITCH_DEMO_STATE app setting).
 *   - Today's live queues (triage, doctor, cashier, HMO desk, lab, radiology,
 *     pharmacy, labour ward) are re-staged on every run: the previous run's
 *     still-pending staged items are cancelled first, so run this again on the
 *     morning of recording to get fresh "today" queues:
 *
 *       npm run seed:pitch            (full)
 *       npm run seed:pitch -- --today-only
 *       npm run seed:pitch -- --check  (verify the target only, writes nothing)
 *
 * SAFETY — this creates known-password staff accounts and fake patients, so it
 * must only ever touch the sample deployment's database:
 *   - DATABASE_URL (and so the local .env, which points at a client's live DB)
 *     is ignored. The target must be given explicitly as PITCH_DATABASE_URL.
 *   - PITCH_DATABASE_URL's host must be SAMPLE_DB_HOST, checked before connecting.
 *   - Once connected, the DB's HOSPITAL_NAME setting must be the sample hospital.
 * If Railway ever reassigns the sample Postgres TCP proxy, update SAMPLE_DB_HOST.
 *
 * Demo phone numbers all use the 0800 000 xxxx toll-free range so WhatsApp
 * notifications triggered during a recording can't reach a real person.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";
import { evaluateAlerts } from "../src/utils/labourAlertEngine";

const SAMPLE_DB_HOST = "sakura.proxy.rlwy.net:42987";
const SAMPLE_HOSPITAL_NAME = "Sample Specialist Hospital";

function resolveSampleDatabaseUrl(): string {
  const url = process.env.PITCH_DATABASE_URL;
  if (!url) {
    throw new Error("PITCH_DATABASE_URL is not set. This script ignores DATABASE_URL/.env on purpose — set PITCH_DATABASE_URL to the sample deployment's Postgres public URL.");
  }
  let host: string;
  try { host = new URL(url).host; } catch { throw new Error("PITCH_DATABASE_URL is not a valid URL."); }
  if (host !== SAMPLE_DB_HOST) {
    throw new Error(`Refusing to run: PITCH_DATABASE_URL points at ${host}, but only the sample database (${SAMPLE_DB_HOST}) is allowed.`);
  }
  return url;
}

let prisma: PrismaClient;
try {
  prisma = new PrismaClient({ datasources: { db: { url: resolveSampleDatabaseUrl() } } });
} catch (e: any) {
  console.error(`❌ ${e.message}`);
  process.exit(1);
}
const TODAY_ONLY = process.argv.includes("--today-only");
const CHECK_ONLY = process.argv.includes("--check");
const DEMO_PASSWORD = "asdf";
const STATE_KEY = "PITCH_DEMO_STATE";

// ── deterministic helpers ────────────────────────────────────────────────────
let seed = 20260927;
function rnd() {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
const randInt = (a: number, b: number) => Math.floor(rnd() * (b - a + 1)) + a;
const r = (a: number, b: number, dp = 1) => (a + rnd() * (b - a)).toFixed(dp);
const id = () => randomUUID();
const pad = (n: number, l = 6) => String(n).padStart(l, "0");

const NOW = new Date();
const START_OF_UTC_DAY = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate()));
/** A time earlier today, never before (UTC) midnight so it always counts as "today" on the server. */
function todayMinusMinutes(m: number) {
  return new Date(Math.max(NOW.getTime() - m * 60000, START_OF_UTC_DAY.getTime() + 5 * 60000));
}
function daysAgoAt(days: number, hour: number, minute = 0) {
  const d = new Date(NOW); d.setDate(d.getDate() - days); d.setHours(hour, minute, 0, 0); return d;
}
const addMin = (d: Date, m: number) => new Date(Math.min(d.getTime() + m * 60000, Date.now() - 60000));
const yearsAgo = (y: number) => { const d = new Date(NOW); d.setFullYear(d.getFullYear() - y); d.setMonth(randInt(0, 11)); d.setDate(randInt(1, 28)); return d; };

async function batch<T>(label: string, rows: T[], fn: (chunk: T[]) => Promise<any>, size = 500) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
  if (rows.length) console.log(`  ✓ ${label}: ${rows.length}`);
}

// ── counters continuing from what's already in the DB ───────────────────────
const YEAR = NOW.getFullYear();
const counters = { patient: 0, invoice: 0, receipt: 0, anc: 0 };
async function loadCounters() {
  const tail = (s?: string | null, sep = "-") => (s ? parseInt(s.split(sep).pop() || "0", 10) || 0 : 0);
  counters.patient = tail((await prisma.patient.findFirst({ where: { hospitalNumber: { startsWith: `EMR-${YEAR}-` } }, orderBy: { hospitalNumber: "desc" } }))?.hospitalNumber);
  counters.invoice = tail((await prisma.invoice.findFirst({ where: { invoiceNo: { startsWith: `INV-${YEAR}-` } }, orderBy: { invoiceNo: "desc" } }))?.invoiceNo);
  counters.receipt = tail((await prisma.payment.findFirst({ where: { receiptNo: { startsWith: `REC-${YEAR}-` } }, orderBy: { receiptNo: "desc" } }))?.receiptNo);
  counters.anc = tail((await prisma.ancBooking.findFirst({ where: { ancNumber: { startsWith: `ANC/${YEAR}/` } }, orderBy: { ancNumber: "desc" } }))?.ancNumber, "/");
}
const nextHospitalNo = () => `EMR-${YEAR}-${pad(++counters.patient)}`;
const nextInvoiceNo = () => `INV-${YEAR}-${pad(++counters.invoice)}`;
const nextReceiptNo = () => `REC-${YEAR}-${pad(++counters.receipt)}`;
const nextAncNo = () => `ANC/${YEAR}/${pad(++counters.anc, 4)}`;

// ═════════════════════════════════════════════════════════════════════════════
// 1. CATALOG
// ═════════════════════════════════════════════════════════════════════════════
const SETTINGS: Record<string, string> = {
  HOSPITAL_NAME: "Sample Specialist Hospital",
  HOSPITAL_TAGLINE: "Excellence in Healthcare",
  HOSPITAL_PHONE: "+234 800 000 0000",
  HOSPITAL_EMAIL: "contact@samplespecialisthospital.com",
  HOSPITAL_ADDRESS: "Plot 24, Hospital Road, Central Business District, Abuja",
};

type Svc = { code: string; name: string; category: string; price: number; labDiscipline?: string; resultTemplate?: string | null };
const H = "HAEMATOLOGY", IM = "IMMUNOLOGY", CP = "CHEMICAL_PATHOLOGY", MB = "MICROBIOLOGY";
const SERVICES: Svc[] = [
  { code: "REG-NEW", name: "New Patient Registration (Card & Folder)", category: "REGISTRATION", price: 2000 },
  { code: "CONS-SPEC", name: "Specialist Consultation (O&G)", category: "CONSULTATION", price: 10000 },
  { code: "CONS-PAED", name: "Paediatric Consultation", category: "CONSULTATION", price: 6000 },
  { code: "PROC-INJ", name: "Injection Administration", category: "PROCEDURE", price: 500 },
  { code: "PROC-NEB", name: "Nebulization", category: "PROCEDURE", price: 2500 },
  { code: "PROC-CATH", name: "Urethral Catheterization", category: "PROCEDURE", price: 3000 },
  { code: "WARD-PAED", name: "Paediatric Ward Bed (per day)", category: "WARD", price: 6000 },
  // Laboratory — existing codes are re-categorised from the unusable generic INVESTIGATION
  { code: "LAB-FBC", name: "Full Blood Count (FBC)", category: "LABORATORY", price: 3500, labDiscipline: H },
  { code: "LAB-ESR", name: "ESR / CRP", category: "LABORATORY", price: 2500, labDiscipline: H },
  { code: "LAB-COA", name: "Coagulation Profile", category: "LABORATORY", price: 5000, labDiscipline: H },
  { code: "LABX-PCV", name: "Packed Cell Volume (PCV)", category: "LABORATORY", price: 1000, labDiscipline: H },
  { code: "LABX-MPS", name: "Malaria Parasite (Blood Film)", category: "LABORATORY", price: 1500, labDiscipline: H },
  { code: "LABX-GEN", name: "Genotype Test", category: "LABORATORY", price: 2500, labDiscipline: H },
  { code: "BLD-G", name: "Blood Group", category: "LABORATORY", price: 2000, labDiscipline: H, resultTemplate: "BLOOD_GROUPING" },
  { code: "LAB-MAL", name: "Malaria Rapid Test", category: "LABORATORY", price: 1500, labDiscipline: IM },
  { code: "LAB-WID", name: "Typhoid Test (Widal)", category: "LABORATORY", price: 2500, labDiscipline: IM },
  { code: "LAB-HIV", name: "HIV Test", category: "LABORATORY", price: 2000, labDiscipline: IM },
  { code: "LABX-HBS", name: "Hepatitis B Surface Antigen (HBsAg)", category: "LABORATORY", price: 3000, labDiscipline: IM },
  { code: "LABX-HCV", name: "Hepatitis C Antibody (Anti-HCV)", category: "LABORATORY", price: 3000, labDiscipline: IM },
  { code: "LABX-VDR", name: "VDRL (Syphilis Screening)", category: "LABORATORY", price: 2500, labDiscipline: IM },
  { code: "LABX-HPY", name: "H. pylori Antibody Test", category: "LABORATORY", price: 3500, labDiscipline: IM },
  { code: "LABX-HCG", name: "Pregnancy Test (Urine hCG)", category: "LABORATORY", price: 1500, labDiscipline: IM },
  { code: "LAB-RBG", name: "Random Blood Glucose", category: "LABORATORY", price: 1000, labDiscipline: CP },
  { code: "LAB-FBG", name: "Fasting Blood Glucose", category: "LABORATORY", price: 1000, labDiscipline: CP },
  { code: "LABX-2HP", name: "2-Hour Postprandial Glucose", category: "LABORATORY", price: 1500, labDiscipline: CP },
  { code: "LABX-HBA", name: "HbA1c (Glycated Haemoglobin)", category: "LABORATORY", price: 8000, labDiscipline: CP },
  { code: "LAB-UEC", name: "Urea, Electrolytes & Creatinine", category: "LABORATORY", price: 6000, labDiscipline: CP },
  { code: "LAB-LFT", name: "Liver Function Tests", category: "LABORATORY", price: 6500, labDiscipline: CP },
  { code: "LABX-LIP", name: "Lipid Profile", category: "LABORATORY", price: 7000, labDiscipline: CP },
  { code: "LABX-URA", name: "Serum Uric Acid", category: "LABORATORY", price: 3000, labDiscipline: CP },
  { code: "LABX-TFT", name: "Thyroid Function Test (TFT)", category: "LABORATORY", price: 15000, labDiscipline: CP },
  { code: "LABX-PSA", name: "Prostate Specific Antigen (PSA)", category: "LABORATORY", price: 8000, labDiscipline: CP },
  { code: "LAB-URI", name: "Urinalysis", category: "LABORATORY", price: 1500, labDiscipline: CP },
  { code: "LABX-STM", name: "Stool Microscopy", category: "LABORATORY", price: 2000, labDiscipline: MB },
  { code: "LAB-BCU", name: "Blood Culture", category: "LABORATORY", price: 8000, labDiscipline: MB, resultTemplate: "MCS" },
  { code: "LABX-UMCS", name: "Urine M/C/S", category: "LABORATORY", price: 5000, labDiscipline: MB, resultTemplate: "MCS" },
  { code: "LABX-HMCS", name: "High Vaginal Swab M/C/S", category: "LABORATORY", price: 5000, labDiscipline: MB, resultTemplate: "MCS" },
  { code: "LABX-SMCS", name: "Stool M/C/S", category: "LABORATORY", price: 5000, labDiscipline: MB, resultTemplate: "MCS" },
  { code: "LABX-WMCS", name: "Wound Swab M/C/S", category: "LABORATORY", price: 5000, labDiscipline: MB, resultTemplate: "MCS" },
  { code: "LABX-AFB", name: "Sputum AFB (Ziehl-Neelsen)", category: "LABORATORY", price: 3000, labDiscipline: MB },
  // Radiology
  { code: "IMG-CXR", name: "Chest X-Ray", category: "RADIOLOGY", price: 6000 },
  { code: "RADX-ABD", name: "Plain Abdominal X-Ray", category: "RADIOLOGY", price: 6000 },
  { code: "RADX-KNE", name: "Knee X-Ray (AP/Lateral)", category: "RADIOLOGY", price: 7000 },
  { code: "RADX-PEL", name: "Pelvis X-Ray", category: "RADIOLOGY", price: 7000 },
  { code: "RADX-HND", name: "Hand / Wrist X-Ray", category: "RADIOLOGY", price: 6000 },
  { code: "RADX-CSP", name: "Cervical Spine X-Ray", category: "RADIOLOGY", price: 7000 },
  { code: "RADX-HSG", name: "Hysterosalpingography (HSG)", category: "RADIOLOGY", price: 35000 },
  { code: "RADX-MAM", name: "Mammography (Bilateral)", category: "RADIOLOGY", price: 25000 },
  { code: "RADX-CTB", name: "CT Brain (Non-contrast)", category: "RADIOLOGY", price: 60000 },
  { code: "RADX-CTC", name: "CT Chest", category: "RADIOLOGY", price: 75000 },
  { code: "RADX-MRB", name: "MRI Brain", category: "RADIOLOGY", price: 150000 },
  { code: "RADX-MRL", name: "MRI Lumbar Spine", category: "RADIOLOGY", price: 150000 },
  // Ultrasound (shares the radiology desk)
  { code: "IMG-AUS", name: "Abdominal Ultrasound", category: "ULTRASOUND", price: 10000 },
  { code: "IMG-OBS", name: "Obstetric Ultrasound (Growth Scan)", category: "ULTRASOUND", price: 12000 },
  { code: "USX-ABP", name: "Abdominopelvic Ultrasound", category: "ULTRASOUND", price: 12000 },
  { code: "USX-TVS", name: "Transvaginal Ultrasound", category: "ULTRASOUND", price: 15000 },
  { code: "USX-BRS", name: "Breast Ultrasound", category: "ULTRASOUND", price: 12000 },
  { code: "USX-THY", name: "Thyroid Ultrasound", category: "ULTRASOUND", price: 12000 },
  { code: "USX-PRS", name: "Prostate / KUB Ultrasound", category: "ULTRASOUND", price: 12000 },
  { code: "USX-SCR", name: "Scrotal Ultrasound", category: "ULTRASOUND", price: 12000 },
  { code: "USX-DOP", name: "Obstetric Doppler Ultrasound", category: "ULTRASOUND", price: 25000 },
  { code: "USX-FOL", name: "Folliculometry (per session)", category: "ULTRASOUND", price: 8000 },
];

type P = { name: string; unit?: string; ref?: string; ranges?: [string, string][]; gen: (c?: string) => string };
const neg = (pos?: string[]) => (c?: string) => (pos && c && pos.includes(c) ? "Positive" : "Negative");
const nonReactive = () => "Non-reactive";
const LAB_PARAMS: Record<string, P[]> = {
  "LAB-FBC": [
    { name: "Haemoglobin (Hb)", unit: "g/dL", ranges: [["Male", "13.0 – 17.0"], ["Female", "12.0 – 15.5"]], gen: (c) => (c === "anaemia" ? r(8.2, 9.8) : r(11.8, 14.6)) },
    { name: "Packed Cell Volume (PCV)", unit: "%", ranges: [["Male", "40 – 52"], ["Female", "36 – 46"]], gen: (c) => (c === "anaemia" ? r(25, 29, 0) : r(35, 44, 0)) },
    { name: "White Blood Cells (WBC)", unit: "× 10⁹/L", ref: "4.0 – 11.0", gen: (c) => (["pneumonia", "uti", "typhoid"].includes(c || "") ? r(11.5, 15.8) : r(4.6, 9.4)) },
    { name: "Neutrophils", unit: "%", ref: "40 – 75", gen: (c) => (c === "pneumonia" ? r(78, 86, 0) : r(45, 68, 0)) },
    { name: "Lymphocytes", unit: "%", ref: "20 – 45", gen: () => r(22, 42, 0) },
    { name: "Monocytes", unit: "%", ref: "2 – 10", gen: () => r(3, 8, 0) },
    { name: "Eosinophils", unit: "%", ref: "1 – 6", gen: () => r(1, 5, 0) },
    { name: "Platelets", unit: "× 10⁹/L", ref: "150 – 400", gen: (c) => (c === "malaria" ? r(110, 145, 0) : r(180, 360, 0)) },
    { name: "MCV", unit: "fL", ref: "80 – 100", gen: (c) => (c === "anaemia" ? r(68, 76, 0) : r(82, 95, 0)) },
  ],
  "LABX-PCV": [{ name: "Packed Cell Volume (PCV)", unit: "%", ranges: [["Male", "40 – 52"], ["Female", "36 – 46"]], gen: (c) => (c === "anaemia" ? r(26, 30, 0) : r(33, 40, 0)) }],
  "LAB-ESR": [
    { name: "ESR (Westergren)", unit: "mm/hr", ranges: [["Male", "0 – 15"], ["Female", "0 – 20"]], gen: () => r(6, 28, 0) },
    { name: "C-Reactive Protein (CRP)", unit: "mg/L", ref: "< 5", gen: () => r(2, 24) },
  ],
  "LAB-COA": [
    { name: "Prothrombin Time (PT)", unit: "sec", ref: "11.0 – 13.5", gen: () => r(11.2, 13.4) },
    { name: "INR", ref: "0.8 – 1.2", gen: () => r(0.9, 1.15, 2) },
    { name: "aPTT", unit: "sec", ref: "25 – 35", gen: () => r(26, 34) },
  ],
  "LABX-MPS": [
    { name: "Malaria Parasite (Blood Film)", ref: "Not seen", gen: (c) => (c === "malaria" ? pick(["P. falciparum (+)", "P. falciparum (++)", "P. falciparum (+++)"]) : "Not seen") },
    { name: "Parasite Density", unit: "parasites/µL", ref: "0", gen: (c) => (c === "malaria" ? String(randInt(2, 60) * 1000) : "0") },
  ],
  "LAB-MAL": [{ name: "Malaria RDT (P. falciparum HRP2)", ref: "Negative", gen: neg(["malaria"]) }],
  "LABX-GEN": [{ name: "Haemoglobin Genotype", ref: "AA", gen: () => pick(["AA", "AA", "AA", "AS"]) }],
  "LAB-WID": [
    { name: "S. Typhi O", ref: "< 1:80", gen: (c) => (c === "typhoid" ? "1:160" : pick(["1:20", "1:40"])) },
    { name: "S. Typhi H", ref: "< 1:80", gen: (c) => (c === "typhoid" ? "1:320" : pick(["1:20", "1:40"])) },
    { name: "S. Paratyphi A O", ref: "< 1:80", gen: () => pick(["1:20", "1:40"]) },
    { name: "S. Paratyphi B O", ref: "< 1:80", gen: () => pick(["1:20", "1:40"]) },
  ],
  "LAB-HIV": [{ name: "HIV 1 & 2 Screening", ref: "Non-reactive", gen: nonReactive }],
  "LABX-HBS": [{ name: "HBsAg", ref: "Non-reactive", gen: (c) => (c === "hepb" ? "Reactive" : "Non-reactive") }],
  "LABX-HCV": [{ name: "Anti-HCV", ref: "Non-reactive", gen: nonReactive }],
  "LABX-VDR": [{ name: "VDRL", ref: "Non-reactive", gen: nonReactive }],
  "LABX-HPY": [{ name: "H. pylori Antibody", ref: "Negative", gen: neg(["pud"]) }],
  "LABX-HCG": [{ name: "Urine hCG", ref: "Negative", gen: neg(["anc"]) }],
  "LAB-RBG": [{ name: "Random Blood Glucose", unit: "mmol/L", ref: "< 7.8", gen: (c) => (c === "dm" ? r(11, 14.5) : r(4.6, 7.2)) }],
  "LAB-FBG": [{ name: "Fasting Blood Glucose", unit: "mmol/L", ref: "3.9 – 5.5", gen: (c) => (c === "dm" ? r(7.4, 10.2) : r(4.2, 5.4)) }],
  "LABX-2HP": [{ name: "2-Hour Postprandial Glucose", unit: "mmol/L", ref: "< 7.8", gen: (c) => (c === "dm" ? r(11.2, 13.8) : r(5.2, 7.4)) }],
  "LABX-HBA": [{ name: "HbA1c", unit: "%", ref: "< 5.7", gen: (c) => (c === "dm" ? r(7.2, 8.9) : r(4.8, 5.6)) }],
  "LAB-UEC": [
    { name: "Sodium (Na+)", unit: "mmol/L", ref: "135 – 145", gen: () => r(136, 143, 0) },
    { name: "Potassium (K+)", unit: "mmol/L", ref: "3.5 – 5.0", gen: () => r(3.6, 4.8) },
    { name: "Chloride (Cl-)", unit: "mmol/L", ref: "98 – 106", gen: () => r(99, 105, 0) },
    { name: "Bicarbonate (HCO3-)", unit: "mmol/L", ref: "22 – 28", gen: () => r(23, 27, 0) },
    { name: "Urea", unit: "mmol/L", ref: "2.5 – 7.1", gen: () => r(3, 6.8) },
    { name: "Creatinine", unit: "µmol/L", ranges: [["Male", "60 – 110"], ["Female", "45 – 90"]], gen: (c) => (c === "htn" ? r(88, 118, 0) : r(58, 96, 0)) },
  ],
  "LAB-LFT": [
    { name: "Total Bilirubin", unit: "µmol/L", ref: "3 – 21", gen: () => r(5, 18, 0) },
    { name: "Direct Bilirubin", unit: "µmol/L", ref: "0 – 5", gen: () => r(1, 4, 0) },
    { name: "ALT (SGPT)", unit: "U/L", ref: "7 – 56", gen: (c) => (c === "hepb" ? r(62, 95, 0) : r(12, 40, 0)) },
    { name: "AST (SGOT)", unit: "U/L", ref: "10 – 40", gen: (c) => (c === "hepb" ? r(48, 80, 0) : r(14, 34, 0)) },
    { name: "Alkaline Phosphatase (ALP)", unit: "U/L", ref: "44 – 147", gen: () => r(60, 130, 0) },
    { name: "Total Protein", unit: "g/L", ref: "60 – 80", gen: () => r(64, 78, 0) },
    { name: "Albumin", unit: "g/L", ref: "35 – 50", gen: () => r(36, 46, 0) },
  ],
  "LABX-LIP": [
    { name: "Total Cholesterol", unit: "mmol/L", ref: "< 5.2", gen: (c) => (c === "htn" ? r(5.4, 6.4) : r(3.8, 5.0)) },
    { name: "Triglycerides", unit: "mmol/L", ref: "< 1.7", gen: (c) => (c === "htn" ? r(1.8, 2.4) : r(0.8, 1.6)) },
    { name: "HDL Cholesterol", unit: "mmol/L", ref: "> 1.0", gen: () => r(1.0, 1.6) },
    { name: "LDL Cholesterol", unit: "mmol/L", ref: "< 3.4", gen: (c) => (c === "htn" ? r(3.5, 4.2) : r(2.0, 3.2)) },
  ],
  "LABX-URA": [{ name: "Serum Uric Acid", unit: "µmol/L", ranges: [["Male", "200 – 430"], ["Female", "140 – 360"]], gen: () => r(220, 410, 0) }],
  "LABX-TFT": [
    { name: "TSH", unit: "mIU/L", ref: "0.4 – 4.0", gen: () => r(0.8, 3.6, 2) },
    { name: "Free T4", unit: "pmol/L", ref: "12 – 22", gen: () => r(13, 20) },
    { name: "Free T3", unit: "pmol/L", ref: "3.1 – 6.8", gen: () => r(3.5, 6) },
  ],
  "LABX-PSA": [{ name: "Total PSA", unit: "ng/mL", ref: "< 4.0", gen: (c) => (c === "bph" ? r(4.6, 7.8) : r(0.6, 3.2)) }],
  "LAB-URI": [
    { name: "Colour", ref: "Pale Yellow", gen: () => pick(["Pale Yellow", "Straw", "Amber"]) },
    { name: "Appearance", ref: "Clear", gen: (c) => (c === "uti" ? "Cloudy" : "Clear") },
    { name: "pH", ref: "4.5 – 8.0", gen: () => pick(["5.5", "6.0", "6.5"]) },
    { name: "Specific Gravity", ref: "1.005 – 1.030", gen: () => pick(["1.010", "1.015", "1.020"]) },
    { name: "Protein", ref: "Negative", gen: (c) => (c === "uti" ? "Trace" : "Negative") },
    { name: "Glucose (Urine)", ref: "Negative", gen: (c) => (c === "dm" ? "++" : "Negative") },
    { name: "Ketones", ref: "Negative", gen: () => "Negative" },
    { name: "Blood", ref: "Negative", gen: (c) => (c === "uti" ? "+" : "Negative") },
    { name: "Leukocytes", ref: "Negative", gen: (c) => (c === "uti" ? "++" : "Negative") },
    { name: "Nitrites", ref: "Negative", gen: neg(["uti"]) },
  ],
  "LABX-STM": [
    { name: "Stool Macroscopy", ref: "Formed, brown", gen: (c) => (c === "ge" ? "Watery, yellowish" : "Formed, brown") },
    { name: "Ova / Cysts", ref: "Not seen", gen: () => pick(["Not seen", "Not seen", "Cysts of E. histolytica seen"]) },
    { name: "Occult Blood", ref: "Negative", gen: () => "Negative" },
  ],
  "LABX-AFB": [{ name: "AFB (Ziehl-Neelsen)", ref: "Not seen", gen: () => "No AFB seen" }],
};

const ANTIBIOTICS: [string, string][] = [
  ["Amoxicillin/Clavulanate", "Penicillin"], ["Ampicillin", "Penicillin"], ["Ceftriaxone", "Cephalosporin"], ["Cefuroxime", "Cephalosporin"],
  ["Ceftazidime", "Cephalosporin"], ["Cefixime", "Cephalosporin"], ["Ciprofloxacin", "Fluoroquinolone"], ["Levofloxacin", "Fluoroquinolone"],
  ["Ofloxacin", "Fluoroquinolone"], ["Gentamicin", "Aminoglycoside"], ["Amikacin", "Aminoglycoside"], ["Azithromycin", "Macrolide"],
  ["Erythromycin", "Macrolide"], ["Nitrofurantoin", "Nitrofuran"], ["Cotrimoxazole", "Sulfonamide"], ["Meropenem", "Carbapenem"],
  ["Imipenem", "Carbapenem"], ["Tetracycline", "Tetracycline"], ["Doxycycline", "Tetracycline"], ["Clindamycin", "Lincosamide"],
  ["Vancomycin", "Glycopeptide"], ["Piperacillin/Tazobactam", "Penicillin"],
];

// [generic, brand, form, strength, unit, baseUnit, conversionFactor, price per pack, category, minStock(packs)]
type D = [string, string | null, string, string, string, string, number, number, string, number];
const DRUGS: D[] = [
  ["Paracetamol", "Emzor Paracetamol", "TABLET", "500mg", "tablet", "card", 10, 150, "Analgesic", 60],
  ["Ibuprofen", null, "TABLET", "400mg", "tablet", "card", 10, 400, "Analgesic", 30],
  ["Diclofenac Sodium", null, "TABLET", "50mg", "tablet", "card", 10, 300, "Analgesic", 30],
  ["Tramadol", null, "CAPSULE", "50mg", "capsule", "card", 10, 800, "Analgesic", 20],
  ["Paracetamol Syrup", null, "SYRUP", "120mg/5ml", "bottle", "bottle", 1, 600, "Analgesic", 20],
  ["Diclofenac Injection", null, "INJECTION", "75mg/3ml", "ampoule", "ampoule", 1, 350, "Analgesic", 30],
  ["Pentazocine Injection", null, "INJECTION", "30mg/ml", "ampoule", "ampoule", 1, 500, "Analgesic", 20],
  ["Morphine", null, "INJECTION", "10mg/ml", "ampoule", "ampoule", 1, 500, "Analgesic", 10],
  ["Artemether/Lumefantrine", "Coartem", "TABLET", "20/120mg", "tablet", "pack", 24, 3500, "Antimalarial", 40],
  ["Dihydroartemisinin/Piperaquine", "P-Alaxin", "TABLET", "40/320mg", "tablet", "pack", 9, 2800, "Antimalarial", 20],
  ["Artesunate Injection", null, "INJECTION", "60mg", "vial", "vial", 1, 2500, "Antimalarial", 30],
  ["Artemether Injection", null, "INJECTION", "80mg/ml", "ampoule", "ampoule", 1, 900, "Antimalarial", 20],
  ["Sulfadoxine/Pyrimethamine", "Fansidar", "TABLET", "500/25mg", "tablet", "pack", 3, 500, "Antimalarial", 20],
  ["Amoxicillin", null, "CAPSULE", "500mg", "capsule", "card", 10, 700, "Antibiotic", 40],
  ["Amoxicillin/Clavulanate", "Augmentin", "TABLET", "625mg", "tablet", "pack", 14, 6500, "Antibiotic", 15],
  ["Ciprofloxacin", null, "TABLET", "500mg", "tablet", "card", 10, 900, "Antibiotic", 30],
  ["Metronidazole", "Flagyl", "TABLET", "400mg", "tablet", "card", 10, 300, "Antibiotic", 40],
  ["Azithromycin", null, "TABLET", "500mg", "tablet", "pack", 3, 1800, "Antibiotic", 20],
  ["Cefuroxime", "Zinnat", "TABLET", "500mg", "tablet", "pack", 10, 5500, "Antibiotic", 10],
  ["Doxycycline", null, "CAPSULE", "100mg", "capsule", "card", 10, 500, "Antibiotic", 20],
  ["Nitrofurantoin", null, "TABLET", "100mg", "tablet", "card", 10, 900, "Antibiotic", 15],
  ["Cotrimoxazole", "Septrin", "TABLET", "480mg", "tablet", "card", 10, 250, "Antibiotic", 20],
  ["Ceftriaxone Injection", "Rocephin", "INJECTION", "1g", "vial", "vial", 1, 1500, "Antibiotic", 40],
  ["Gentamicin Injection", null, "INJECTION", "80mg/2ml", "ampoule", "ampoule", 1, 300, "Antibiotic", 30],
  ["Metronidazole Infusion", null, "IV_FLUID", "500mg/100ml", "bottle", "bottle", 1, 800, "Antibiotic", 30],
  ["Amoxicillin Suspension", null, "SUSPENSION", "125mg/5ml", "bottle", "bottle", 1, 900, "Antibiotic", 20],
  ["Amlodipine", null, "TABLET", "5mg", "tablet", "card", 10, 400, "Antihypertensive", 30],
  ["Amlodipine", null, "TABLET", "10mg", "tablet", "card", 10, 600, "Antihypertensive", 30],
  ["Lisinopril", null, "TABLET", "10mg", "tablet", "card", 10, 700, "Antihypertensive", 30],
  ["Losartan", null, "TABLET", "50mg", "tablet", "card", 10, 1200, "Antihypertensive", 20],
  ["Nifedipine SR", null, "TABLET", "20mg", "tablet", "card", 10, 500, "Antihypertensive", 20],
  ["Methyldopa", "Aldomet", "TABLET", "250mg", "tablet", "card", 10, 600, "Antihypertensive", 20],
  ["Hydrochlorothiazide", null, "TABLET", "25mg", "tablet", "card", 10, 300, "Antihypertensive", 20],
  ["Atorvastatin", null, "TABLET", "20mg", "tablet", "card", 10, 1500, "Cardiovascular", 15],
  ["Aspirin (Low dose)", null, "TABLET", "75mg", "tablet", "card", 10, 200, "Cardiovascular", 20],
  ["Metformin", null, "TABLET", "500mg", "tablet", "card", 10, 400, "Antidiabetic", 40],
  ["Glibenclamide", null, "TABLET", "5mg", "tablet", "card", 10, 300, "Antidiabetic", 20],
  ["Insulin Soluble", "Actrapid", "INJECTION", "100IU/ml", "vial", "vial", 1, 9500, "Antidiabetic", 8],
  ["Insulin Biphasic 30/70", "Mixtard", "INJECTION", "100IU/ml", "vial", "vial", 1, 9500, "Antidiabetic", 8],
  ["Omeprazole", null, "CAPSULE", "20mg", "capsule", "card", 10, 600, "Gastrointestinal", 30],
  ["Magnesium Trisilicate", null, "SUSPENSION", "200ml", "bottle", "bottle", 1, 700, "Gastrointestinal", 20],
  ["Metoclopramide", "Plasil", "TABLET", "10mg", "tablet", "card", 10, 300, "Gastrointestinal", 20],
  ["Metoclopramide Injection", null, "INJECTION", "10mg/2ml", "ampoule", "ampoule", 1, 250, "Gastrointestinal", 20],
  ["Hyoscine Butylbromide", "Buscopan", "TABLET", "10mg", "tablet", "card", 10, 900, "Gastrointestinal", 20],
  ["Loperamide", null, "CAPSULE", "2mg", "capsule", "card", 10, 300, "Gastrointestinal", 15],
  ["Oral Rehydration Salts", "ORS", "SACHET", "20.5g", "sachet", "sachet", 1, 150, "Gastrointestinal", 60],
  ["Loratadine", null, "TABLET", "10mg", "tablet", "card", 10, 500, "Antihistamine", 20],
  ["Cetirizine", null, "TABLET", "10mg", "tablet", "card", 10, 400, "Antihistamine", 20],
  ["Chlorpheniramine", "Piriton", "TABLET", "4mg", "tablet", "card", 10, 150, "Antihistamine", 20],
  ["Salbutamol Inhaler", "Ventolin", "INHALER", "100mcg", "inhaler", "inhaler", 1, 2500, "Respiratory", 10],
  ["Salbutamol", null, "TABLET", "4mg", "tablet", "card", 10, 200, "Respiratory", 20],
  ["Prednisolone", null, "TABLET", "5mg", "tablet", "card", 10, 300, "Corticosteroid", 20],
  ["Hydrocortisone Injection", null, "INJECTION", "100mg", "vial", "vial", 1, 800, "Corticosteroid", 15],
  ["Dexamethasone Injection", null, "INJECTION", "4mg/ml", "ampoule", "ampoule", 1, 300, "Corticosteroid", 20],
  ["Cough Syrup (Diphenhydramine)", "Benylin", "SYRUP", "100ml", "bottle", "bottle", 1, 1800, "Respiratory", 15],
  ["Folic Acid", null, "TABLET", "5mg", "tablet", "card", 10, 100, "Vitamins & Haematinics", 40],
  ["Ferrous Sulphate", null, "TABLET", "200mg", "tablet", "card", 10, 150, "Vitamins & Haematinics", 40],
  ["Vitamin B Complex", null, "SYRUP", "100ml", "bottle", "bottle", 1, 600, "Vitamins & Haematinics", 20],
  ["Vitamin C", null, "TABLET", "100mg", "tablet", "card", 10, 100, "Vitamins & Haematinics", 30],
  ["Prenatal Multivitamin", "Pregnacare", "TABLET", "Original", "tablet", "pack", 30, 6500, "Vitamins & Haematinics", 10],
  ["Zinc Sulphate", null, "TABLET", "20mg", "tablet", "card", 10, 400, "Vitamins & Haematinics", 20],
  ["Oxytocin", null, "INJECTION", "10IU/ml", "ampoule", "ampoule", 1, 400, "Obstetric", 30],
  ["Misoprostol", "Cytotec", "TABLET", "200mcg", "tablet", "pack", 4, 1200, "Obstetric", 10],
  ["Magnesium Sulphate 50%", null, "INJECTION", "5g/10ml", "ampoule", "ampoule", 1, 700, "Obstetric", 20],
  ["Ergometrine", null, "INJECTION", "0.5mg/ml", "ampoule", "ampoule", 1, 500, "Obstetric", 15],
  ["Tranexamic Acid Injection", null, "INJECTION", "500mg/5ml", "ampoule", "ampoule", 1, 1200, "Obstetric", 15],
  ["Vitamin K (Phytomenadione)", null, "INJECTION", "1mg/0.5ml", "ampoule", "ampoule", 1, 600, "Obstetric", 15],
  ["Hydralazine Injection", null, "INJECTION", "20mg/ml", "ampoule", "ampoule", 1, 3500, "Obstetric", 5],
  ["Lidocaine 2%", null, "INJECTION", "20ml", "vial", "vial", 1, 800, "Anaesthetic", 10],
  ["Diazepam", null, "INJECTION", "10mg/2ml", "ampoule", "ampoule", 1, 300, "CNS", 15],
  ["Tamsulosin", null, "CAPSULE", "0.4mg", "capsule", "card", 10, 1500, "Urology", 10],
  ["Fluconazole", null, "CAPSULE", "150mg", "capsule", "card", 1, 800, "Antifungal", 15],
  ["Clotrimazole Cream", "Canesten", "CREAM", "1% 20g", "tube", "tube", 1, 700, "Antifungal", 15],
  ["Clotrimazole Pessary", null, "SUPPOSITORY", "100mg", "pessary", "pack", 6, 1200, "Antifungal", 10],
  ["Albendazole", null, "TABLET", "400mg", "tablet", "tablet", 1, 400, "Anthelmintic", 20],
  ["Chloramphenicol Eye Drops", null, "DROPS", "0.5% 10ml", "bottle", "bottle", 1, 800, "Ophthalmic", 10],
  ["Normal Saline 0.9%", null, "IV_FLUID", "1000ml", "bag", "bag", 1, 800, "IV Fluid", 40],
  ["Ringer's Lactate", null, "IV_FLUID", "1000ml", "bag", "bag", 1, 850, "IV Fluid", 40],
  ["Dextrose 5%", null, "IV_FLUID", "500ml", "bag", "bag", 1, 700, "IV Fluid", 30],
  ["Dextrose/Saline", null, "IV_FLUID", "500ml", "bag", "bag", 1, 700, "IV Fluid", 30],
  ["Syringe 5ml", null, "CONSUMABLE", "5ml", "piece", "piece", 1, 100, "Consumable / Supply", 100],
  ["Syringe 10ml", null, "CONSUMABLE", "10ml", "piece", "piece", 1, 150, "Consumable / Supply", 100],
  ["IV Cannula 20G", null, "CONSUMABLE", "20G", "piece", "piece", 1, 400, "Consumable / Supply", 50],
  ["IV Giving Set", null, "CONSUMABLE", "Standard", "piece", "piece", 1, 500, "Consumable / Supply", 50],
  ["Surgical Gloves", null, "CONSUMABLE", "Size 7.5", "pair", "pair", 1, 250, "Consumable / Supply", 100],
  ["Urine Bag", null, "CONSUMABLE", "2L", "piece", "piece", 1, 600, "Consumable / Supply", 20],
  ["Foley Catheter", null, "CONSUMABLE", "16Fr", "piece", "piece", 1, 1000, "Consumable / Supply", 20],
  ["Gauze Pack", null, "CONSUMABLE", "Sterile", "pack", "pack", 1, 400, "Consumable / Supply", 40],
  ["Cotton Wool", null, "CONSUMABLE", "100g", "roll", "roll", 1, 800, "Consumable / Supply", 20],
];
// Deliberately low on the pharmacy shelf so the stock-alert screen has something to show.
const LOW_STOCK = new Set(["Artemether/Lumefantrine", "Ceftriaxone Injection", "Amlodipine 10mg", "Oxytocin", "Insulin Soluble"]);
const NEAR_EXPIRY = new Set(["Amoxicillin Suspension", "Metoclopramide Injection"]);

type Catalog = { svc: Record<string, { id: string; name: string; price: number; category: string }>; drug: Record<string, { id: string; name: string; strength: string; price: number; cf: number }> };

async function seedCatalog(): Promise<Catalog> {
  console.log("⚙️  Settings");
  for (const [key, value] of Object.entries(SETTINGS)) {
    await prisma.appSetting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }

  console.log("💵 Services (lab, radiology, ultrasound, others)");
  for (const s of SERVICES) {
    const data: any = { name: s.name, category: s.category, price: s.price, isActive: true, labDiscipline: s.labDiscipline ?? null };
    if (s.resultTemplate !== undefined) data.resultTemplate = s.resultTemplate;
    const existing = await prisma.service.findFirst({ where: { OR: [{ code: s.code }, { name: s.name }] } });
    if (existing) await prisma.service.update({ where: { id: existing.id }, data: { ...data, code: s.code } });
    else await prisma.service.create({ data: { ...data, code: s.code } });
  }
  // Any other test still stuck under the generic category can't be ordered by doctors — move it.
  for (const s of await prisma.service.findMany({ where: { category: "INVESTIGATION" } })) {
    const isImaging = /x-?ray|scan|ultrasound|mri|ct\s|doppler/i.test(s.name);
    await prisma.service.update({ where: { id: s.id }, data: { category: isImaging ? (/ultrasound|doppler/i.test(s.name) ? "ULTRASOUND" : "RADIOLOGY") : "LABORATORY" } });
  }

  console.log("🧪 Lab parameters, reference ranges & antibiotic panel");
  for (const [code, params] of Object.entries(LAB_PARAMS)) {
    const service = await prisma.service.findUnique({ where: { code } });
    if (!service) continue;
    for (let i = 0; i < params.length; i++) {
      const p = params[i];
      const refRange = p.ref ?? p.ranges?.map(([l, t]) => `${l}: ${t}`).join("; ") ?? null;
      const lp = await prisma.labParameter.upsert({ where: { name: p.name }, update: { unit: p.unit ?? null, refRange }, create: { name: p.name, unit: p.unit ?? null, refRange } });
      if (p.ranges) {
        await prisma.labReferenceRange.deleteMany({ where: { labParameterId: lp.id } });
        await prisma.labReferenceRange.createMany({ data: p.ranges.map(([label, rangeText], order) => ({ labParameterId: lp.id, label, rangeText, order })) });
      }
      await prisma.serviceLabParameter.upsert({
        where: { serviceId_labParameterId: { serviceId: service.id, labParameterId: lp.id } },
        update: { order: i }, create: { serviceId: service.id, labParameterId: lp.id, order: i },
      });
    }
  }
  for (const [name, cls] of ANTIBIOTICS) await prisma.antibiotic.upsert({ where: { name }, update: { class: cls }, create: { name, class: cls } });

  console.log("🛏️  Linking wards to their bed-fee services");
  const wardSvc: Record<string, string> = { "General Ward": "WARD-GEN", "Female Ward": "WARD-GEN", "Maternity Ward": "WARD-MAT", "Paediatric Ward": "WARD-PAED", "ICU": "WARD-ICU" };
  for (const [ward, code] of Object.entries(wardSvc)) {
    const s = await prisma.service.findUnique({ where: { code } });
    if (s) await prisma.ward.updateMany({ where: { name: ward }, data: { serviceId: s.id } });
  }

  console.log("💊 Drug formulary, stock, batches & alerts");
  const pharmacist = await prisma.user.findUnique({ where: { email: "pharmacist@sample.hospital" } });
  let sku = 0;
  for (const [generic, brand, form, strength, unit, baseUnit, cf, price, category, minStock] of DRUGS) {
    sku++;
    const data: any = { genericName: generic, brandName: brand, form, strength, unit, baseUnit, conversionFactor: cf, sellingPrice: price, category, minimumStock: minStock, isActive: true, requiresLoadingDose: generic === "Artesunate Injection" };
    const existing = await prisma.drugItem.findFirst({ where: { genericName: generic, strength } });
    const drug = existing
      ? await prisma.drugItem.update({ where: { id: existing.id }, data: { ...data, sku: existing.sku ?? `SSH-D${pad(sku, 3)}` } })
      : await prisma.drugItem.create({ data: { ...data, sku: `SSH-D${pad(sku, 3)}` } });

    const low = LOW_STOCK.has(generic) && !(generic === "Amlodipine" && strength === "5mg") || LOW_STOCK.has(`${generic} ${strength}`);
    const shopQty = low ? Math.max(1, Math.floor(minStock / 4)) : randInt(minStock + 10, minStock * 3);
    const storeQty = low ? randInt(0, 5) : randInt(minStock * 3, minStock * 8);
    await prisma.shopStock.upsert({ where: { drugItemId: drug.id }, update: { quantity: shopQty }, create: { drugItemId: drug.id, quantity: shopQty } });
    await prisma.storeStock.upsert({ where: { drugItemId: drug.id }, update: { quantity: storeQty }, create: { drugItemId: drug.id, quantity: storeQty } });

    if (!(await prisma.stockReceipt.findFirst({ where: { drugItemId: drug.id, notes: "Opening stock (demo)" } }))) {
      const expiry = new Date(NOW); expiry.setDate(expiry.getDate() + (NEAR_EXPIRY.has(generic) ? 40 : randInt(240, 900)));
      await prisma.stockReceipt.create({
        data: {
          drugItemId: drug.id, quantity: storeQty + shopQty, batchNumber: `B${YEAR}${pad(randInt(100, 999), 3)}${String.fromCharCode(65 + (sku % 26))}`,
          expiryDate: expiry, unitCost: Math.round(price * 0.7), supplier: pick(["Emzor Pharmaceuticals", "Fidson Healthcare", "May & Baker Nigeria", "Swiss Pharma Nigeria", "Juhel Nigeria"]),
          receivedById: pharmacist?.id, notes: "Opening stock (demo)", receivedAt: daysAgoAt(randInt(20, 60), 10),
        },
      });
    }
    const alertType = low ? "CRITICALLY_LOW" : NEAR_EXPIRY.has(generic) ? "NEAR_EXPIRY" : null;
    if (alertType && !(await prisma.stockAlert.findFirst({ where: { drugItemId: drug.id, alertType: alertType as any, resolvedAt: null } }))) {
      await prisma.stockAlert.create({
        data: {
          drugItemId: drug.id, alertType: alertType as any,
          message: low ? `${generic} ${strength} is critically low: ${shopQty} ${baseUnit}(s) left on the shelf (minimum ${minStock}).` : `${generic} ${strength} batch expires in 40 days.`,
        },
      });
    }
  }

  await prisma.hmoCompany.updateMany({ where: { name: "Reliance HMO" }, data: { contactEmail: "claims@reliancehmo.example" } });
  await prisma.hmoCompany.updateMany({ where: { name: "Hygeia HMO" }, data: { contactEmail: "claims@hygeiahmo.example" } });

  const svc: Catalog["svc"] = {};
  for (const s of await prisma.service.findMany()) if (s.code) svc[s.code] = { id: s.id, name: s.name, price: Number(s.price), category: s.category };
  const drug: Catalog["drug"] = {};
  for (const d of await prisma.drugItem.findMany()) { const v = { id: d.id, name: d.genericName, strength: d.strength || "", price: Number(d.sellingPrice || 0), cf: d.conversionFactor || 1 }; drug[`${d.genericName} ${d.strength}`] = v; if (!drug[d.genericName] || d.strength !== "10mg") drug[d.genericName] = v; }
  console.log(`  ✓ ${Object.keys(svc).length} services, ${Object.keys(drug).length} drugs`);
  return { svc, drug };
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. DEMO STAFF
// ═════════════════════════════════════════════════════════════════════════════
const STAFF = [
  { key: "owner", role: "PROPRIETOR", first: "Olusegun", last: "Adebayo", email: "owner@sample.hospital", salary: 0, finance: true },
  { key: "admin", role: "ADMIN", first: "Musa", last: "Danladi", email: "admin@sample.hospital", salary: 350000, finance: true },
  { key: "doctor", role: "DOCTOR", first: "Adaeze", last: "Nwosu", email: "doctor@sample.hospital", salary: 650000 },
  { key: "obgyn", role: "DOCTOR", first: "Ibrahim", last: "Suleiman", email: "obgyn@sample.hospital", salary: 900000 },
  { key: "nurse", role: "NURSE", first: "Hauwa", last: "Bello", email: "nurse@sample.hospital", salary: 280000, head: true },
  { key: "midwife", role: "NURSE", first: "Comfort", last: "Akpan", email: "midwife@sample.hospital", salary: 260000 },
  { key: "reception", role: "RECEPTIONIST", first: "Blessing", last: "Okafor", email: "reception@sample.hospital", salary: 150000 },
  { key: "hmo", role: "RECEPTIONIST", first: "Zainab", last: "Umar", email: "hmo@sample.hospital", salary: 170000 },
  { key: "cashier", role: "CASHIER", first: "Tunde", last: "Balogun", email: "cashier@sample.hospital", salary: 160000 },
  { key: "pharmacist", role: "PHARMACIST", first: "Yusuf", last: "Abdullahi", email: "pharmacist@sample.hospital", salary: 380000, head: true },
  { key: "pharmtech", role: "PHARMACY_TECH", first: "Esther", last: "John", email: "pharmtech@sample.hospital", salary: 150000 },
  { key: "labsci", role: "LAB_SCIENTIST", first: "Chinedu", last: "Obi", email: "lab@sample.hospital", salary: 350000, head: true },
  { key: "labtech", role: "LAB_TECHNICIAN", first: "Fatima", last: "Garba", email: "labtech@sample.hospital", salary: 180000 },
  { key: "radiology", role: "RADIOLOGIST", first: "Folake", last: "Adeyemi", email: "radiology@sample.hospital", salary: 750000 },
  { key: "accountant", role: "ACCOUNTANT", first: "Emeka", last: "Nnamdi", email: "accountant@sample.hospital", salary: 320000, finance: true },
] as const;
type Staff = Record<(typeof STAFF)[number]["key"], { id: string; first: string; last: string }>;

async function seedStaff(): Promise<Staff> {
  console.log("👤 Demo staff accounts");
  const hash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const out: any = {};
  let n = 0;
  for (const s of STAFF) {
    n++;
    const u = await prisma.user.upsert({
      where: { email: s.email },
      update: { firstName: s.first, lastName: s.last, role: s.role as any, isActive: true, passwordHash: hash },
      create: {
        staffId: `SSH-${pad(n, 3)}`, email: s.email, passwordHash: hash, firstName: s.first, lastName: s.last, role: s.role as any,
        phone: `0800000${pad(9000 + n, 4)}`, canApproveFinance: !!(s as any).finance, isHeadOfCadre: !!(s as any).head,
        baseSalary: s.salary, bankCode: "058", bankAccountNumber: `01${pad(randInt(10000000, 99999999), 8)}`,
      },
    });
    out[s.key] = { id: u.id, first: s.first, last: s.last };
  }
  console.log(`  ✓ ${STAFF.length} staff (password ${DEMO_PASSWORD})`);
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. DEMO PATIENTS
// ═════════════════════════════════════════════════════════════════════════════
type Pat = { key: string; first: string; last: string; gender: "MALE" | "FEMALE"; age: number; pay?: "INSURANCE" | "OUT_OF_POCKET"; hmo?: string; blood?: string };
const NAMED: Pat[] = [
  { key: "chioma", first: "Chioma", last: "Eze", gender: "FEMALE", age: 32, pay: "INSURANCE", hmo: "Reliance HMO", blood: "O_POSITIVE" },
  // waiting for the nurse
  { key: "emeka", first: "Emeka", last: "Okafor", gender: "MALE", age: 45 },
  { key: "fatima", first: "Fatima", last: "Abubakar", gender: "FEMALE", age: 28 },
  { key: "tunde", first: "Tunde", last: "Bakare", gender: "MALE", age: 61, pay: "INSURANCE", hmo: "Hygeia HMO" },
  // waiting for the doctor
  { key: "grace", first: "Grace", last: "Adeyemi", gender: "FEMALE", age: 38 },
  { key: "ibrahim", first: "Ibrahim", last: "Musa", gender: "MALE", age: 52 },
  { key: "ngozi", first: "Ngozi", last: "Obi", gender: "FEMALE", age: 24, pay: "INSURANCE", hmo: "NHIS" },
  // cashier
  { key: "kelechi", first: "Adeola", last: "Bola", gender: "MALE", age: 35 },
  { key: "aisha", first: "Aisha", last: "Bello", gender: "FEMALE", age: 30 },
  { key: "segun", first: "Segun", last: "Afolabi", gender: "MALE", age: 41 },
  // HMO desk
  { key: "blessing", first: "Blessing", last: "Etim", gender: "FEMALE", age: 36, pay: "INSURANCE", hmo: "Hygeia HMO" },
  { key: "yusuf", first: "Yusuf", last: "Danjuma", gender: "MALE", age: 48, pay: "INSURANCE", hmo: "NHIS" },
  // lab
  { key: "adebayo", first: "Adebayo", last: "Ogunleye", gender: "MALE", age: 29 },
  { key: "halima", first: "Halima", last: "Sani", gender: "FEMALE", age: 33 },
  { key: "chinedu", first: "Chinedu", last: "Ugwu", gender: "MALE", age: 55 },
  { key: "musa", first: "Musa", last: "Garba", gender: "MALE", age: 19 },
  // radiology
  { key: "joy", first: "Joy", last: "Okon", gender: "FEMALE", age: 27 },
  { key: "olumide", first: "Olumide", last: "Coker", gender: "MALE", age: 63 },
  { key: "zainab", first: "Zainab", last: "Lawal", gender: "FEMALE", age: 40 },
  // pharmacy
  { key: "peter", first: "Peter", last: "Okoro", gender: "MALE", age: 34 },
  { key: "hauwa", first: "Hauwa", last: "Idris", gender: "FEMALE", age: 26 },
  { key: "samuel", first: "Samuel", last: "Adeleke", gender: "MALE", age: 58, pay: "INSURANCE", hmo: "AXA Mansard Health" },
  // wards & maternity
  { key: "kabiru", first: "Kabiru", last: "Aliyu", gender: "MALE", age: 47 },
  { key: "esther", first: "Esther", last: "Nnaji", gender: "FEMALE", age: 31 },
  { key: "daniel", first: "Daniel", last: "Chukwu", gender: "MALE", age: 6 },
  { key: "amina", first: "Amina", last: "Yakubu", gender: "FEMALE", age: 26, blood: "B_POSITIVE" },
  { key: "rukayat", first: "Rukayat", last: "Salami", gender: "FEMALE", age: 30, blood: "O_POSITIVE" },
  { key: "folake", first: "Folake", last: "Adewale", gender: "FEMALE", age: 29 },
  { key: "maryam", first: "Maryam", last: "Usman", gender: "FEMALE", age: 34, pay: "INSURANCE", hmo: "NHIS" },
];
const MALE = ["Obinna", "Femi", "Babatunde", "Suleiman", "Aliyu", "Victor", "Godwin", "Efe", "Nnamdi", "Uche", "Ikenna", "Abdullahi", "Ahmed", "John", "Kunle", "Bashir", "Chukwuemeka", "Tobi", "Hassan", "Friday"];
const FEMALE = ["Ifeoma", "Nkechi", "Bukola", "Yetunde", "Patience", "Hadiza", "Ruth", "Temitope", "Kemi", "Amarachi", "Rahma", "Oluwaseun", "Adaobi", "Salamatu", "Gloria", "Precious", "Mercy", "Hannah", "Bilkisu", "Chiamaka"];
const SURNAMES = ["Okonkwo", "Balogun", "Ekanem", "Onyeka", "Umeh", "Olawale", "Ojo", "Fashola", "Mohammed", "Oyelaran", "Anyanwu", "Ibekwe", "Adamu", "Bassey", "Ogundipe", "Nwachukwu", "Tijani", "Oladipo", "Ezeh", "Ahmadu", "Onuoha", "Akande", "Shehu", "Edet"];
const STREETS = ["Aminu Kano Crescent, Wuse II", "Ademola Adetokunbo Crescent, Wuse II", "Gimbiya Street, Garki", "Adetokunbo Ademola Street, Asokoro", "Ahmadu Bello Way, Kado", "Obafemi Awolowo Way, Jabi", "Nnamdi Azikiwe Street, Lugbe", "Kubwa Expressway, Kubwa", "Gwarinpa 3rd Avenue, Gwarinpa", "Airport Road, Lugbe"];

async function seedPatients(staff: Staff) {
  console.log("🧑‍🤝‍🧑 Demo patients");
  const hmos = Object.fromEntries((await prisma.hmoCompany.findMany()).map((h) => [h.name, h.id]));
  const all: Pat[] = [...NAMED];
  for (let i = 0; i < 70; i++) {
    const gender = rnd() < 0.55 ? "FEMALE" : "MALE";
    const ins = rnd() < 0.25;
    all.push({ key: `h${i}`, first: gender === "FEMALE" ? pick(FEMALE) : pick(MALE), last: pick(SURNAMES), gender, age: randInt(18, 78), pay: ins ? "INSURANCE" : "OUT_OF_POCKET", hmo: ins ? pick(["Reliance HMO", "Hygeia HMO", "NHIS", "AXA Mansard Health"]) : undefined });
  }
  const out: Record<string, any> = {};
  let n = 0, created = 0;
  for (const p of all) {
    n++;
    const legacy = `PITCH-${pad(n, 3)}`;
    let row = await prisma.patient.findFirst({ where: { legacyHospitalNumber: legacy } });
    if (!row) {
      const dob = yearsAgo(p.age);
      row = await prisma.patient.create({
        data: {
          hospitalNumber: nextHospitalNo(), legacyHospitalNumber: legacy, firstName: p.first, lastName: p.last, dob, gender: p.gender,
          bloodGroup: (p.blood as any) ?? null, phone: `0800000${pad(n, 4)}`, address: `${randInt(2, 60)} ${pick(STREETS)}`, city: "Abuja", state: "FCT",
          email: p.age > 17 ? `${p.first}.${p.last}`.toLowerCase() + "@example.com" : null,
          nextOfKinFirstName: pick([...MALE, ...FEMALE]), nextOfKinLastName: p.last, nextOfKinPhone: `0800001${pad(n, 4)}`,
          nextOfKinRelationship: p.age < 16 ? "Mother" : pick(["Spouse", "Sibling", "Father", "Mother", "Son", "Daughter"]),
          paymentType: (p.pay ?? "OUT_OF_POCKET") as any, hmoCompanyId: p.hmo ? hmos[p.hmo] : null,
          insurancePolicyNo: p.hmo ? `${p.hmo.slice(0, 3).toUpperCase()}/${randInt(1000, 9999)}/${pad(randInt(1, 9999), 4)}` : null,
          registeredById: staff.reception.id, createdAt: daysAgoAt(randInt(50, 400), 9),
        },
      });
      created++;
    }
    out[p.key] = { ...row, age: p.age, key: p.key };
  }
  console.log(`  ✓ ${all.length} demo patients (${created} new)`);
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. CLINICAL BUILDERS (shared by history + today)
// ═════════════════════════════════════════════════════════════════════════════
type Rx = [drug: string, dose: string, freq: string, dur: string, qty: number, route: string];
type Cond = { key: string; complaints: [string, string][]; hpi: string; diag: string; ddx: string[]; tests: string[]; rx: Rx[]; plan: string; sex?: "F" | "M"; minAge?: number; maxAge?: number; weight: number };
const CONDITIONS: Cond[] = [
  { key: "malaria", weight: 10, complaints: [["Fever", "3 days"], ["Headache", "2 days"], ["Body aches", "2 days"]], hpi: "Intermittent high-grade fever with chills and rigors, associated with frontal headache and generalised body weakness. No neck stiffness, no vomiting.", diag: "Uncomplicated Malaria", ddx: ["Typhoid Fever", "Viral Syndrome"], tests: ["LABX-MPS", "LAB-FBC"], rx: [["Artemether/Lumefantrine", "4 tablets", "BD", "3 days", 24, "Oral"], ["Paracetamol", "2 tablets", "TDS", "3 days", 18, "Oral"]], plan: "ACT for 3 days, antipyretics, oral fluids. Return if vomiting or persistent fever after 48 hours." },
  { key: "typhoid", weight: 5, complaints: [["Fever", "1 week"], ["Abdominal pain", "4 days"]], hpi: "Step-ladder fever for one week with abdominal discomfort and loss of appetite. History of street food intake.", diag: "Enteric (Typhoid) Fever", ddx: ["Malaria", "Gastroenteritis"], tests: ["LAB-WID", "LAB-FBC"], rx: [["Ciprofloxacin", "1 tablet", "BD", "7 days", 14, "Oral"], ["Paracetamol", "2 tablets", "TDS", "5 days", 30, "Oral"]], plan: "Oral fluoroquinolone for 7 days, hand hygiene counselling. Review in one week." },
  { key: "uti", weight: 5, sex: "F", complaints: [["Painful urination", "4 days"], ["Frequency", "4 days"]], hpi: "Dysuria and frequency with suprapubic discomfort. No flank pain, no vaginal discharge.", diag: "Uncomplicated Urinary Tract Infection", ddx: ["Vaginitis"], tests: ["LAB-URI", "LABX-UMCS"], rx: [["Nitrofurantoin", "1 tablet", "BD", "5 days", 10, "Oral"], ["Paracetamol", "2 tablets", "TDS", "3 days", 18, "Oral"]], plan: "Nitrofurantoin, increase fluid intake. Adjust per culture result." },
  { key: "urti", weight: 7, complaints: [["Cough", "5 days"], ["Catarrh", "5 days"], ["Sore throat", "3 days"]], hpi: "Productive cough with clear sputum, nasal congestion and sore throat. No breathlessness.", diag: "Upper Respiratory Tract Infection", ddx: ["Allergic Rhinitis"], tests: [], rx: [["Amoxicillin", "1 capsule", "TDS", "5 days", 15, "Oral"], ["Loratadine", "1 tablet", "OD", "5 days", 5, "Oral"], ["Paracetamol", "2 tablets", "TDS", "3 days", 18, "Oral"]], plan: "Antibiotics, antihistamine, warm fluids." },
  { key: "htn", weight: 6, minAge: 38, complaints: [["Headache", "1 week"], ["Dizziness", "3 days"]], hpi: "Known hypertensive on medication, occipital headaches and occasional dizziness. Adherence fair.", diag: "Essential Hypertension", ddx: ["Secondary Hypertension"], tests: ["LAB-UEC", "LABX-LIP"], rx: [["Amlodipine 10mg", "1 tablet", "OD", "30 days", 30, "Oral"], ["Lisinopril", "1 tablet", "OD", "30 days", 30, "Oral"]], plan: "Optimise antihypertensives, low-salt diet, home BP monitoring. Review in 4 weeks." },
  { key: "dm", weight: 5, minAge: 35, complaints: [["Excessive urination", "3 weeks"], ["Excessive thirst", "3 weeks"]], hpi: "Polyuria, polydipsia and weight loss. Family history of diabetes.", diag: "Type 2 Diabetes Mellitus", ddx: ["Diabetes Insipidus"], tests: ["LAB-FBG", "LABX-HBA", "LAB-URI"], rx: [["Metformin", "1 tablet", "BD", "30 days", 60, "Oral"], ["Glibenclamide", "1 tablet", "OD", "30 days", 30, "Oral"]], plan: "Oral hypoglycaemics, dietician review, glucose monitoring." },
  { key: "pud", weight: 4, complaints: [["Upper abdominal pain", "2 weeks"], ["Heartburn", "2 weeks"]], hpi: "Epigastric burning pain worse on empty stomach, relieved by food. Frequent NSAID use.", diag: "Peptic Ulcer Disease", ddx: ["GERD", "Gastritis"], tests: ["LABX-HPY"], rx: [["Omeprazole", "1 capsule", "BD", "14 days", 28, "Oral"], ["Magnesium Trisilicate", "10ml", "TDS", "7 days", 1, "Oral"]], plan: "PPI for 2 weeks, avoid NSAIDs, eat small frequent meals." },
  { key: "ge", weight: 4, complaints: [["Diarrhoea", "2 days"], ["Vomiting", "1 day"]], hpi: "Watery stools 6-8 times daily with vomiting. Mild dehydration.", diag: "Acute Gastroenteritis", ddx: ["Cholera", "Food Poisoning"], tests: ["LABX-STM"], rx: [["Oral Rehydration Salts", "1 sachet", "TDS", "3 days", 9, "Oral"], ["Metronidazole", "1 tablet", "TDS", "5 days", 15, "Oral"], ["Metoclopramide", "1 tablet", "TDS", "3 days", 9, "Oral"]], plan: "Rehydration, antibiotics, return if unable to keep fluids down." },
  { key: "pneumonia", weight: 3, minAge: 20, complaints: [["Cough", "1 week"], ["Fever", "5 days"], ["Chest pain", "3 days"]], hpi: "Productive cough with yellowish sputum, fever and right-sided pleuritic chest pain.", diag: "Community-Acquired Pneumonia", ddx: ["Pulmonary Tuberculosis"], tests: ["IMG-CXR", "LAB-FBC"], rx: [["Amoxicillin/Clavulanate", "1 tablet", "BD", "7 days", 14, "Oral"], ["Paracetamol", "2 tablets", "TDS", "5 days", 30, "Oral"]], plan: "Oral antibiotics, chest X-ray, review in 48 hours." },
  { key: "lbp", weight: 3, minAge: 30, complaints: [["Low back pain", "3 weeks"]], hpi: "Mechanical low back pain after lifting, no radiation, no bladder or bowel symptoms.", diag: "Mechanical Low Back Pain", ddx: ["Lumbar Spondylosis"], tests: ["RAD-LSX"], rx: [["Diclofenac Sodium", "1 tablet", "BD", "7 days", 14, "Oral"], ["Omeprazole", "1 capsule", "OD", "7 days", 7, "Oral"]], plan: "Analgesia, physiotherapy referral, posture advice." },
  { key: "anc", weight: 4, sex: "F", minAge: 20, maxAge: 40, complaints: [["Routine antenatal review", "—"]], hpi: "Pregnant at about 24 weeks, good fetal movements. No bleeding or leaking.", diag: "Normal Pregnancy (Second Trimester)", ddx: [], tests: ["LABX-PCV", "LAB-URI", "IMG-OBS"], rx: [["Folic Acid", "1 tablet", "OD", "30 days", 30, "Oral"], ["Ferrous Sulphate", "1 tablet", "OD", "30 days", 30, "Oral"]], plan: "Continue haematinics, next ANC visit in 4 weeks." },
  { key: "pid", weight: 2, sex: "F", minAge: 18, maxAge: 45, complaints: [["Lower abdominal pain", "1 week"], ["Vaginal discharge", "1 week"]], hpi: "Bilateral lower abdominal pain with offensive vaginal discharge.", diag: "Pelvic Inflammatory Disease", ddx: ["Ectopic Pregnancy", "UTI"], tests: ["LABX-HMCS", "USX-ABP"], rx: [["Doxycycline", "1 capsule", "BD", "14 days", 28, "Oral"], ["Metronidazole", "1 tablet", "BD", "14 days", 28, "Oral"]], plan: "Antibiotics for 14 days, partner treatment." },
  { key: "bph", weight: 2, sex: "M", minAge: 55, complaints: [["Poor urinary stream", "3 months"], ["Night-time urination", "3 months"]], hpi: "Hesitancy, poor stream and nocturia 3-4 times nightly.", diag: "Benign Prostatic Hyperplasia", ddx: ["Prostate Cancer"], tests: ["LABX-PSA", "USX-PRS"], rx: [["Tamsulosin", "1 capsule", "OD", "30 days", 30, "Oral"]], plan: "Alpha-blocker, urology review if PSA rising." },
  { key: "anaemia", weight: 2, complaints: [["Easy fatigue", "1 month"], ["Dizziness", "2 weeks"]], hpi: "Progressive fatigue and exertional breathlessness. Heavy menses / poor diet.", diag: "Iron Deficiency Anaemia", ddx: ["Anaemia of Chronic Disease"], tests: ["LAB-FBC"], rx: [["Ferrous Sulphate", "1 tablet", "BD", "30 days", 60, "Oral"], ["Folic Acid", "1 tablet", "OD", "30 days", 30, "Oral"], ["Vitamin C", "1 tablet", "OD", "30 days", 30, "Oral"]], plan: "Haematinics, dietary advice, repeat FBC in 4 weeks." },
  { key: "allergy", weight: 2, complaints: [["Sneezing", "2 weeks"], ["Itchy eyes", "2 weeks"]], hpi: "Seasonal sneezing and rhinorrhoea, worse in the mornings (harmattan).", diag: "Allergic Rhinitis", ddx: ["Common Cold"], tests: [], rx: [["Cetirizine", "1 tablet", "OD", "10 days", 10, "Oral"]], plan: "Antihistamine, avoid dust exposure." },
];
const condByKey = Object.fromEntries(CONDITIONS.map((c) => [c.key, c]));
function pickCondition(p: any): Cond {
  const ok = CONDITIONS.filter((c) => (!c.sex || (c.sex === "F") === (p.gender === "FEMALE")) && (!c.minAge || p.age >= c.minAge) && (!c.maxAge || p.age <= c.maxAge));
  const total = ok.reduce((s, c) => s + c.weight, 0);
  let x = rnd() * total;
  for (const c of ok) { x -= c.weight; if (x <= 0) return c; }
  return ok[0];
}

const RADIOLOGY_REPORTS: Record<string, { findings: string; impression: string }> = {
  "IMG-CXR": { findings: "PA view. Patchy air-space opacity in the right lower zone with air bronchograms. Costophrenic angles are clear. Cardiac size is within normal limits (CTR 0.48). Bony thorax intact.", impression: "Right lower lobe pneumonia." },
  "RAD-LSX": { findings: "AP and lateral views. Normal lumbar lordosis. Mild anterior osteophytes at L4/L5. Disc spaces preserved. No listhesis or fracture.", impression: "Early lumbar spondylosis. No acute bony injury." },
  "IMG-OBS": { findings: "Single live intrauterine fetus in cephalic presentation. FHR 146 bpm. BPD, HC, AC and FL consistent with 24 weeks 2 days. Placenta fundo-posterior, grade I. Adequate liquor (AFI 14 cm).", impression: "Single live intrauterine pregnancy at 24w2d. EDD consistent with dates." },
  "USX-ABP": { findings: "Uterus anteverted, normal size. Endometrium 8 mm. Both ovaries normal. Small amount of free fluid in the pouch of Douglas. Liver, kidneys and spleen normal.", impression: "Minimal pelvic free fluid, suggestive of pelvic inflammation. Otherwise normal study." },
  "USX-PRS": { findings: "Prostate enlarged, measuring 48 x 42 x 40 mm (volume ~42 ml), homogeneous echotexture. Post-void residual 90 ml. Both kidneys normal, no hydronephrosis.", impression: "Benign prostatic enlargement with significant post-void residual." },
  "IMG-AUS": { findings: "Liver normal in size and echotexture. Gallbladder, pancreas and spleen normal. Both kidneys normal with good corticomedullary differentiation.", impression: "Normal abdominal ultrasound." },
};

const SENSITIVITY = ["Ciprofloxacin", "Nitrofurantoin", "Ceftriaxone", "Gentamicin", "Amoxicillin/Clavulanate", "Cotrimoxazole"];
async function buildResult(code: string, cond: string, antibiotics: Record<string, string>, svcName: string, gender?: string) {
  if (RADIOLOGY_REPORTS[code] || /^(IMG|RAD|USX|ULT)/.test(code)) {
    const rep = RADIOLOGY_REPORTS[code] || { findings: "Study performed and reviewed. No significant abnormality detected.", impression: "Normal study." };
    return { result: rep.impression, resultData: { findings: rep.findings, impression: rep.impression, images: [] } };
  }
  if (["LABX-UMCS", "LABX-HMCS", "LABX-SMCS", "LABX-WMCS", "LAB-BCU"].includes(code)) {
    const specimen = { "LABX-UMCS": "Urine", "LABX-HMCS": "Other", "LABX-SMCS": "Stool", "LABX-WMCS": "Wound Swab", "LAB-BCU": "Blood" }[code]!;
    const growth = cond === "uti" || cond === "pid";
    const organism = code === "LABX-HMCS" ? "Klebsiella pneumoniae" : "Escherichia coli";
    return {
      result: growth ? `Significant growth of ${organism}` : "No growth after 48 hours of incubation",
      resultData: {
        mcs: {
          specimenType: specimen,
          microscopy: { appearance: growth ? "Turbid" : "Clear", wbcPusCells: growth ? "15-20/HPF" : "0-2/HPF", rbc: growth ? "3-5/HPF" : "Nil", epithelialCells: "Few", casts: "Nil", organismsSeen: growth ? "Gram-negative rods" : "Nil", otherFindings: "" },
          culture: { growth: growth ? "Yes" : "No", organisms: growth ? [{ organism, colonyCount: "> 10^5 CFU/mL" }] : [], cultureNotes: "" },
          sensitivity: growth ? SENSITIVITY.map((a, i) => ({ antibioticId: antibiotics[a], antibioticName: a, result: i === 5 ? "R" : i === 4 ? "I" : "S" })) : [],
        },
      },
    };
  }
  if (code === "BLD-G") {
    return { result: "O Positive", resultData: { bloodGrouping: { forwardGrouping: { antiA: "Negative", antiB: "Negative", antiD: "Positive" }, reverseGrouping: { aCells: "Positive", bCells: "Positive" }, interpretedGroup: "O_POSITIVE", method: "Tube Method", remarks: "" } } };
  }
  const defs = LAB_PARAMS[code];
  if (!defs) return { result: "Within normal limits", resultData: "Within normal limits" };
  const parameters = defs.map((p) => ({
    name: p.name, value: p.gen(cond), unit: p.unit || "", refRange: p.ref ?? p.ranges?.map(([l, t]) => `${l}: ${t}`).join("; ") ?? "",
    referenceRanges: p.ranges ? p.ranges.map(([label, rangeText]) => ({ label, rangeText })) : undefined,
  }));
  const data: Record<string, string> = {};
  parameters.forEach((p) => (data[p.name.toLowerCase().replace(/[^a-z0-9]/g, "_")] = `${p.value} ${p.unit}`.trim()));
  const summary = code === "LABX-MPS" ? parameters[0].value : parameters.slice(0, 3).map((p) => `${p.name}: ${p.value} ${p.unit}`.trim()).join(", ");
  return { result: summary, resultData: { template: svcName, data, parameters } };
}

const HMO_AUTH_PREFIX: Record<string, string> = { "Reliance HMO": "RHL", "Hygeia HMO": "HYG", "NHIS": "NHIS", "AXA Mansard Health": "AXA" };

type EncounterStage = "COMPLETED" | "WAITING_PAYMENT" | "HMO_PENDING" | "WAITING_RESULTS" | "WAITING_PHARMACY";
type BuildOpts = {
  patient: any; cond: Cond; when: Date; doctor: { id: string }; nurse: { id: string }; stage: EncounterStage; firstVisit: boolean;
  urgency?: string; queueNumber: number; notes?: string; hmoName?: string; testsOverride?: string[]; rxOverride?: Rx[];
};

class Writer {
  visits: any[] = []; vitals: any[] = []; encounters: any[] = []; investigations: any[] = []; prescriptions: any[] = []; rxLines: any[] = [];
  dispenses: any[] = []; invoices: any[] = []; invoiceLines: any[] = []; payments: any[] = [];
  constructor(private cat: Catalog, private staff: Staff, private antibiotics: Record<string, string>) {}

  vitalsFor(visitId: string, when: Date, nurseId: string, cond?: string, age = 35) {
    const htn = cond === "htn";
    const feverish = ["malaria", "typhoid", "pneumonia", "uti"].includes(cond || "");
    return {
      id: id(), visitId, recordedById: nurseId, recordedAt: when,
      temperature: Number(feverish ? r(37.9, 39.2) : r(36.4, 37.2)), bloodPressureSystolic: htn ? randInt(150, 168) : randInt(108, 132),
      bloodPressureDiastolic: htn ? randInt(94, 104) : randInt(68, 86), pulseRate: feverish ? randInt(96, 112) : randInt(68, 88), respiratoryRate: randInt(14, 20),
      spo2: randInt(96, 99), weight: age < 12 ? Number(r(18, 26)) : Number(r(52, 92)), height: age < 12 ? 1.15 : Number(r(1.52, 1.84, 2)), painScore: randInt(0, 4),
    };
  }

  async build(o: BuildOpts) {
    const { patient, cond, when, stage } = o;
    const isIns = patient.paymentType === "INSURANCE";
    const visitId = id(), encId = id();
    const done = stage === "COMPLETED";
    const visitStatus = done ? "COMPLETED" : stage === "HMO_PENDING" ? "WAITING_RESULTS" : stage;
    this.visits.push({ id: visitId, patientId: patient.id, doctorId: o.doctor.id, nurseId: o.nurse.id, status: visitStatus, type: "OUTPATIENT", queueNumber: o.queueNumber, visitDate: when, checkedOutAt: done ? addMin(when, randInt(90, 200)) : null, checkedInById: this.staff.reception.id, notes: o.notes ?? null, createdAt: when });
    this.vitals.push(this.vitalsFor(visitId, addMin(when, 10), o.nurse.id, cond.key, patient.age));
    const consultAt = addMin(when, 30);
    this.encounters.push({
      id: encId, patientId: patient.id, visitId, doctorId: o.doctor.id, createdById: o.doctor.id, type: "OUTPATIENT", status: done ? "LOCKED" : "SUBMITTED",
      consultationType: o.firstVisit ? "CONS-NEW" : "CONS-FUP", presentingComplaints: cond.complaints.map(([complaint, duration]) => ({ complaint, duration })),
      historyOfPresentingComplaint: cond.hpi, allergyHistory: patient.firstName === "Chioma" ? "Penicillin — generalised rash (2019)" : "No known drug allergies",
      generalExamination: { conscious: true, alert: true, oriented: true, distress: "no distress", appearance: "not ill-looking", hydration: cond.key === "ge" ? "mildly dehydrated" : "well hydrated", nutrition: "well nourished", pallor: cond.key === "anaemia", jaundice: false, cyanosis: false, clubbing: false, pedalEdema: false, lymphadenopathy: false },
      problemList: [cond.diag], differentialDiagnoses: cond.ddx, managementPlan: cond.plan, submittedAt: consultAt, lockedAt: done ? addMin(consultAt, 120) : null, createdAt: consultAt,
    });

    const invoiceId = id();
    const lines: any[] = [];
    const authCode = isIns ? `${HMO_AUTH_PREFIX[o.hmoName || ""] || "HMO"}-${randInt(100000, 999999)}` : null;
    const lineApproval = isIns ? (stage === "HMO_PENDING" ? "PENDING" : "APPROVED") : "PENDING";
    const addLine = (l: any) => lines.push({ id: id(), invoiceId, quantity: 1, approvalStatus: lineApproval, authCode: lineApproval === "APPROVED" ? authCode : null, serviceId: null, drugItemId: null, ...l });

    const consult = this.cat.svc[o.firstVisit ? "CONS-NEW" : "CONS-FUP"];
    addLine({ serviceId: consult.id, description: consult.name, unitPrice: consult.price, totalPrice: consult.price });

    const tests = o.testsOverride ?? cond.tests;
    const resultedAt = addMin(consultAt, randInt(60, 150));
    for (const code of tests) {
      const s = this.cat.svc[code];
      if (!s) continue;
      const completed = done;
      const res = completed ? await buildResult(code, cond.key, this.antibiotics, s.name, patient.gender) : null;
      const isImaging = s.category === "RADIOLOGY" || s.category === "ULTRASOUND";
      this.investigations.push({
        id: id(), encounterId: encId, patientId: patient.id, serviceId: s.id, orderedById: o.doctor.id,
        techId: completed ? (isImaging ? this.staff.radiology.id : pick([this.staff.labsci.id, this.staff.labtech.id])) : null,
        status: completed ? "COMPLETED" : "PENDING", urgency: o.urgency ?? "ROUTINE", result: res?.result ?? null, resultData: res?.resultData ?? undefined,
        resultedAt: completed ? resultedAt : null, createdAt: consultAt,
        activityLogs: completed ? [{ action: "Result saved (COMPLETED)", date: resultedAt.toISOString(), userId: isImaging ? this.staff.radiology.id : this.staff.labsci.id, userName: isImaging ? "Folake Adeyemi" : "Chinedu Obi", userRole: isImaging ? "RADIOLOGIST" : "LAB_SCIENTIST" }] : undefined,
      });
      addLine({ serviceId: s.id, description: s.name, unitPrice: s.price, totalPrice: s.price });
    }

    const rxList = o.rxOverride ?? cond.rx;
    if (rxList.length) {
      const rxId = id();
      const dispensed = done;
      this.prescriptions.push({ id: rxId, encounterId: encId, patientId: patient.id, doctorId: o.doctor.id, status: dispensed ? "DISPENSED" : "PENDING", createdAt: consultAt });
      for (const [dname, dose, freq, dur, qty, route] of rxList) {
        const d = this.cat.drug[dname];
        if (!d) continue;
        const packs = Math.ceil(qty / (d.cf || 1));
        const lineId = id();
        this.rxLines.push({ id: lineId, prescriptionId: rxId, drugItemId: d.id, drugName: `${d.name} ${d.strength}`.trim(), dose, frequency: freq, duration: dur, quantity: qty, route, dispensedQty: dispensed ? packs : 0, status: dispensed ? "DISPENSED" : "PENDING" });
        if (dispensed) this.dispenses.push({ id: id(), prescriptionLineId: lineId, dispensedById: this.staff.pharmacist.id, quantity: packs, batchNumber: `B${YEAR}${randInt(100, 999)}`, dispensedAt: addMin(resultedAt, 20) });
        addLine({ drugItemId: d.id, description: `${d.name} ${d.strength} ${dose} (${freq} for ${dur}) x${qty}`, quantity: packs, unitPrice: d.price, totalPrice: d.price * packs });
      }
    }

    const total = lines.reduce((s, l) => s + l.totalPrice, 0);
    let status = "ISSUED", paid = 0, cleared = false;
    if (isIns) {
      if (stage !== "HMO_PENDING") { status = "PAID"; cleared = true; }
    } else if (stage === "WAITING_PAYMENT") {
      status = "ISSUED";
    } else if (done) {
      const roll = rnd();
      if (roll < 0.88) { status = "PAID"; paid = total; } else if (roll < 0.95) { status = "PARTIAL"; paid = Math.round(total * 0.5 / 100) * 100; } else { status = "ISSUED"; }
      cleared = paid > 0;
    } else { status = "PAID"; paid = total; cleared = true; }
    const paidAt = addMin(consultAt, randInt(10, 40));
    this.invoices.push({
      id: invoiceId, invoiceNo: "", patientId: patient.id, encounterId: encId, status, totalAmount: total, paidAmount: paid, discount: 0, netAmount: total,
      balanceDue: isIns ? (status === "PAID" ? 0 : total) : total - paid, paymentType: patient.paymentType, issuedAt: consultAt, paidAt: status === "PAID" ? paidAt : null,
      isClearedToQueue: cleared, clearedById: isIns && cleared ? this.staff.hmo.id : null, clearedAt: isIns && cleared ? paidAt : null, createdAt: consultAt, _sortAt: consultAt,
    });
    this.invoiceLines.push(...lines);
    if (paid > 0) {
      const method = pick(["POS", "POS", "POS", "CASH", "CASH", "BANK_TRANSFER", "BANK_TRANSFER", "PAYMENT_LINK"]);
      this.payments.push({ id: id(), invoiceId, processedById: this.staff.cashier.id, amount: paid, method, receiptNo: "", reference: method === "CASH" ? null : `MNP${randInt(10000000, 99999999)}`, paidAt, createdAt: paidAt });
    }
    return { visitId, encId, invoiceId, total };
  }

  async flush() {
    this.invoices.sort((a, b) => a._sortAt - b._sortAt).forEach((i) => { i.invoiceNo = nextInvoiceNo(); delete i._sortAt; });
    this.payments.sort((a, b) => a.paidAt - b.paidAt).forEach((p) => (p.receiptNo = nextReceiptNo()));
    await batch("visits", this.visits, (c) => prisma.visit.createMany({ data: c }));
    await batch("vital signs", this.vitals, (c) => prisma.vitalSigns.createMany({ data: c }));
    await batch("encounters", this.encounters, (c) => prisma.encounter.createMany({ data: c }));
    await batch("investigations", this.investigations, (c) => prisma.investigation.createMany({ data: c }));
    await batch("prescriptions", this.prescriptions, (c) => prisma.prescription.createMany({ data: c }));
    await batch("prescription lines", this.rxLines, (c) => prisma.prescriptionLine.createMany({ data: c }));
    await batch("dispenses", this.dispenses, (c) => prisma.dispense.createMany({ data: c }));
    await batch("invoices", this.invoices, (c) => prisma.invoice.createMany({ data: c }));
    await batch("invoice lines", this.invoiceLines, (c) => prisma.invoiceLine.createMany({ data: c }));
    await batch("payments", this.payments, (c) => prisma.payment.createMany({ data: c }));
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. HISTORY (once): 45 days of outpatient activity, claims, finance, ANC
// ═════════════════════════════════════════════════════════════════════════════
async function seedHistory(cat: Catalog, staff: Staff, pats: Record<string, any>, antibiotics: Record<string, string>) {
  console.log("📚 45 days of clinic history");
  const w = new Writer(cat, staff, antibiotics);
  const pool = Object.values(pats).filter((p) => p.age >= 12);
  const seen = new Set<string>();
  const hmoNameById = Object.fromEntries((await prisma.hmoCompany.findMany()).map((h) => [h.id, h.name]));

  // Chioma's own history so her record isn't empty on camera.
  for (const [days, key] of [[84, "malaria"], [36, "urti"]] as [number, string][]) {
    await w.build({ patient: pats.chioma, cond: condByKey[key], when: daysAgoAt(days, 9, 20), doctor: staff.doctor, nurse: staff.nurse, stage: "COMPLETED", firstVisit: days === 84, queueNumber: 3, hmoName: "Reliance HMO" });
    seen.add(pats.chioma.id);
  }
  for (let d = 45; d >= 1; d--) {
    const day = daysAgoAt(d, 8);
    const n = day.getDay() === 0 ? randInt(2, 4) : day.getDay() === 6 ? randInt(5, 8) : randInt(8, 14);
    for (let i = 0; i < n; i++) {
      const p = pick(pool);
      if (p.key === "chioma") continue;
      await w.build({
        patient: p, cond: pickCondition(p), when: daysAgoAt(d, randInt(8, 15), randInt(0, 59)), doctor: rnd() < 0.7 ? staff.doctor : staff.obgyn, nurse: rnd() < 0.6 ? staff.nurse : staff.midwife,
        stage: "COMPLETED", firstVisit: !seen.has(p.id), queueNumber: i + 1, hmoName: hmoNameById[p.hmoCompanyId],
      });
      seen.add(p.id);
    }
  }
  await w.flush();

  console.log("🏦 HMO claims for last month");
  const lastMonth = new Date(NOW.getFullYear(), NOW.getMonth() - 1, 1);
  const period = `${lastMonth.getFullYear()}-${pad(lastMonth.getMonth() + 1, 2)}`;
  const range = { gte: new Date(Date.UTC(lastMonth.getFullYear(), lastMonth.getMonth(), 1)), lt: new Date(Date.UTC(NOW.getFullYear(), NOW.getMonth(), 1)) };
  const statusByHmo: Record<string, string> = { "Reliance HMO": "PAID", "Hygeia HMO": "SUBMITTED", "NHIS": "APPROVED", "AXA Mansard Health": "ACKNOWLEDGED" };
  for (const h of await prisma.hmoCompany.findMany()) {
    const lines = await prisma.invoiceLine.findMany({
      where: { approvalStatus: "APPROVED", monthlyClaimLine: { is: null }, invoice: { paymentType: "INSURANCE", patient: { hmoCompanyId: h.id }, createdAt: range } },
      include: { invoice: { include: { patient: true } } },
    });
    if (!lines.length) continue;
    const status = statusByHmo[h.name] || "SUBMITTED";
    const amount = lines.reduce((s, l) => s + Number(l.totalPrice), 0);
    const submittedAt = new Date(NOW.getFullYear(), NOW.getMonth(), 3, 11);
    await prisma.insuranceClaim.create({
      data: {
        insurerName: h.name, hmoCompanyId: h.id, monthlyClaimPeriod: period, status: status as any, claimAmount: amount,
        amountReceived: status === "PAID" ? amount : null, submittedAt, acknowledgedAt: status !== "SUBMITTED" ? addMin(submittedAt, 60 * 24 * 3) : null,
        approvedAt: ["APPROVED", "PAID"].includes(status) ? addMin(submittedAt, 60 * 24 * 10) : null, paidAt: status === "PAID" ? addMin(submittedAt, 60 * 24 * 18) : null,
        claimLines: lines.map((l) => ({ invoiceLineId: l.id, serviceDescription: `${l.description} (${l.invoice.patient.firstName} ${l.invoice.patient.lastName})`, authCode: l.authCode, amount: Number(l.totalPrice) })),
        lines: { create: lines.map((l) => ({ invoiceLineId: l.id })) },
        notes: `Monthly claim ${period}`,
      },
    });
    console.log(`  ✓ ${h.name} ${period}: ${lines.length} lines, ₦${amount.toLocaleString()} (${status})`);
  }

  console.log("🏥 Discharged admissions & ward history");
  // (active admissions are staged with today's queues)

  console.log("💼 Expenses, payroll, roster, requisitions");
  const expenseDefs: [string, string, number][] = [
    ["Fuel & Generator", "Diesel for hospital generator (1,000 litres)", 1250000], ["Utilities", "AEDC electricity bill", 480000], ["Medical Supplies", "Laboratory reagents (Mindray FBC analyser)", 620000],
    ["Maintenance", "Servicing of theatre air-conditioners", 180000], ["Cleaning & Sanitation", "Monthly cleaning contract", 250000], ["Medical Supplies", "Oxygen cylinder refills (20 units)", 300000],
    ["Staff Welfare", "Staff end-of-month lunch", 95000], ["Utilities", "Internet subscription (fibre, 100Mbps)", 150000], ["Maintenance", "Ambulance tyres and servicing", 210000],
    ["Fuel & Generator", "Diesel top-up (500 litres)", 625000], ["Medical Supplies", "X-ray films and processing chemicals", 340000], ["Security", "Private security contract", 400000],
  ];
  const expenses = expenseDefs.map(([category, description, amount], i) => {
    const pending = i >= expenseDefs.length - 3;
    return { id: id(), amount, category, description, date: daysAgoAt(pending ? i - 8 : 40 - i * 3, 11), status: pending ? "DRAFT" : "PAID", recordedById: staff.accountant.id, approvedById: pending ? null : staff.owner.id };
  });
  await batch("expenses", expenses as any[], (c) => prisma.expense.createMany({ data: c }));

  const payable = STAFF.filter((s) => s.salary > 0);
  const monthKey = (offset: number) => { const d = new Date(NOW.getFullYear(), NOW.getMonth() + offset, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}`; };
  const payrolls = payable.flatMap((s) => [-1, 0].map((off) => {
    const base = s.salary, tax = Math.round(base * 0.07), bonus = off === -1 && s.key === "labsci" ? 25000 : 0, ded = Math.round(base * 0.08);
    return { id: id(), userId: staff[s.key].id, monthYear: monthKey(off), baseSalary: base, bonuses: bonus, deductions: ded, tax, netPay: base + bonus - ded - tax, status: off === -1 ? "PAID" : "DRAFT", approvedById: off === -1 ? staff.owner.id : null };
  }));
  await prisma.payroll.createMany({ data: payrolls as any[], skipDuplicates: true });
  // Revenue report counts PAID payroll by updatedAt — stamp last month's run as paid on the
  // 28th of that month, not today, or it lands in this month's P&L. (@updatedAt can't be
  // set through the client, hence raw SQL.)
  const paidOn = new Date(NOW.getFullYear(), NOW.getMonth() - 1, 28, 12);
  await prisma.$executeRaw`UPDATE payrolls SET "updatedAt" = ${paidOn}, "createdAt" = ${paidOn} WHERE "monthYear" = ${monthKey(-1)} AND status = 'PAID'`;
  console.log(`  ✓ payroll: ${payrolls.length}`);

  const monday = new Date(NOW); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const shifts: [string, string][] = [["Morning", "08:00 - 14:00"], ["Afternoon", "14:00 - 20:00"], ["Night", "20:00 - 08:00"]];
  const deptOf: Record<string, string> = { doctor: "OPD", obgyn: "Maternity", nurse: "OPD", midwife: "Maternity", reception: "Records", hmo: "HMO Desk", cashier: "Accounts", pharmacist: "Pharmacy", pharmtech: "Pharmacy", labsci: "Laboratory", labtech: "Laboratory", radiology: "Radiology" };
  const rosters: any[] = [];
  Object.keys(deptOf).forEach((k, ki) => {
    for (let d = 0; d < 7; d++) {
      const date = new Date(Date.UTC(monday.getFullYear(), monday.getMonth(), monday.getDate() + d));
      const shift = shifts[(ki + d) % 3];
      rosters.push({ id: id(), userId: (staff as any)[k].id, shift: (ki + d) % 7 === 6 ? "Off" : shift[0], shiftHours: (ki + d) % 7 === 6 ? null : shift[1], department: deptOf[k], date, createdById: staff.admin.id });
    }
  });
  await prisma.dutyRoster.createMany({ data: rosters, skipDuplicates: true });
  console.log(`  ✓ duty roster: ${rosters.length}`);

  await prisma.purchaseRequisition.createMany({
    data: [
      { requestedById: staff.pharmacist.id, department: "Pharmacy", itemDescription: "Artemether/Lumefantrine 20/120mg (Coartem) — 200 packs", quantity: 200, estimatedCost: 560000, reason: "Stock critically low; high malaria season demand", priority: "URGENT", status: "PENDING" },
      { requestedById: staff.labsci.id, department: "Laboratory", itemDescription: "Widal and HBsAg rapid test kits", quantity: 40, estimatedCost: 180000, reason: "Monthly reagent replenishment", status: "PENDING" },
      { requestedById: staff.nurse.id, department: "Nursing", itemDescription: "IV cannulas (20G) and giving sets", quantity: 500, estimatedCost: 220000, reason: "Ward consumables", status: "APPROVED", reviewedById: staff.owner.id, reviewedAt: daysAgoAt(3, 12) },
    ] as any[],
  });

  console.log("🤰 ANC bookings");
  const anc = [
    { p: pats.folake, weeks: 30, g: 2, para: 1, consultant: "Dr. Ibrahim Suleiman", flag: null as string | null },
    { p: pats.maryam, weeks: 16, g: 3, para: 2, consultant: "Dr. Ibrahim Suleiman", flag: "Previous caesarean section (2022)" },
    { p: pats.joy, weeks: 24, g: 1, para: 0, consultant: "Dr. Ibrahim Suleiman", flag: null },
  ];
  for (const a of anc) await createAncBooking(a.p, a.weeks, a.g, a.para, a.consultant, a.flag, staff);
}

async function createAncBooking(p: any, weeks: number, gravida: number, para: number, consultant: string, redFlag: string | null, staff: Staff) {
  const lmp = new Date(NOW.getTime() - weeks * 7 * 86400000);
  const edd = new Date(lmp.getTime() + 280 * 86400000);
  const bookingWeeks = Math.max(10, weeks - 12);
  const booking = await prisma.ancBooking.create({
    data: {
      patientId: p.id, ancNumber: nextAncNo(), bookingDate: new Date(lmp.getTime() + bookingWeeks * 7 * 86400000), consultant,
      husbandName: `${pick(MALE)} ${p.lastName}`, husbandOccupation: pick(["Civil Servant", "Trader", "Engineer", "Banker", "Teacher"]), husbandPhone: "08000002000",
      gravida, para, miscarriages: 0, livingChildren: para, lmp, edd, egaAtBooking: `${bookingWeeks} weeks`, status: "ACTIVE", bookingOfficerId: staff.midwife.id, billingPlan: "ALL_INCLUSIVE",
      medicalHistory: { create: { redFlag, fhHypertension: rnd() < 0.4, fhHypertensionRelation: "Mother" } },
      previousPregnancies: para ? { create: Array.from({ length: para }, (_, i) => ({ orderNumber: i + 1, dateOfBirth: yearsAgo(2 + i * 3), durationOfPregnancy: "39 weeks", modeOfDelivery: redFlag && i === para - 1 ? "Caesarean Section" : "SVD", placeOfBirth: "Hospital", birthWeight: `${r(2.9, 3.6)} kg`, sex: pick(["Male", "Female"]), statusOfChild: "Alive" })) } : undefined,
      primaryAssessment: { create: { assessmentDate: new Date(lmp.getTime() + bookingWeeks * 7 * 86400000), generalCondition: "Good", pallor: "Nil", jaundice: "Nil", pedalOedema: "Nil", pulse: "82", bp: "110/70", temperature: "36.7", respiratoryRate: "18", heightCm: 163, weightKg: 64, bmi: 24.1, fundalHeightCm: bookingWeeks, noOfFetuses: 1, fetalHeartSounds: "Present", riskAssessmentStatus: redFlag ? "HIGH_RISK" : "LOW_RISK", riskAssessmentComments: redFlag || "No risk factors identified", assessedById: staff.obgyn.id } },
    },
  });
  const visits = Math.max(1, Math.floor((weeks - bookingWeeks) / 4));
  const fus = Array.from({ length: visits }, (_, i) => {
    const ga = bookingWeeks + (i + 1) * 4;
    return { bookingId: booking.id, visitDate: new Date(lmp.getTime() + ga * 7 * 86400000), visitNumber: i + 1, gestationalAgeDays: ga * 7, fundalHeightCm: ga, lie: ga > 28 ? "Longitudinal" : null, presentationPosition: ga > 28 ? "Cephalic" : null, fetalHeartSounds: "Present (144 bpm)", bpMmhg: pick(["110/70", "115/75", "120/80"]), weightKg: 64 + i * 1.5, oedema: "Nil", urineProtein: "Nil", urineSugar: "Nil", pcv: `${randInt(32, 37)}%`, remarks: "Satisfactory progress", nextAppointmentDate: new Date(lmp.getTime() + (ga + 4) * 7 * 86400000), seenById: staff.obgyn.id };
  });
  await prisma.ancFollowupVisit.createMany({ data: fus });
  return booking;
}

// ═════════════════════════════════════════════════════════════════════════════
// 6. TODAY — live queues for the recording (re-staged every run)
// ═════════════════════════════════════════════════════════════════════════════
async function retirePreviousStage(state: any) {
  const s = state.today;
  if (!s) return;
  console.log("🧹 Retiring the previous run's staged queues");
  await prisma.investigation.updateMany({ where: { encounterId: { in: s.encounterIds }, status: "PENDING" }, data: { status: "CANCELLED" } });
  await prisma.prescriptionLine.updateMany({ where: { prescription: { encounterId: { in: s.encounterIds } }, status: "PENDING" }, data: { status: "CANCELLED" } });
  await prisma.prescription.updateMany({ where: { encounterId: { in: s.encounterIds }, status: "PENDING" }, data: { status: "CANCELLED" } });
  await prisma.invoice.updateMany({ where: { encounterId: { in: s.encounterIds }, status: { in: ["ISSUED", "PARTIAL"] } }, data: { status: "WAIVED", balanceDue: 0, notes: "Demo re-stage" } });
  await prisma.visit.updateMany({ where: { id: { in: s.visitIds }, status: { notIn: ["COMPLETED"] } }, data: { status: "CANCELLED" } });
  if (s.labourId) await prisma.labourRecord.updateMany({ where: { id: s.labourId, status: "ACTIVE" }, data: { status: "TRANSFERRED" } });
  if (s.admissionIds?.length) {
    const adms = await prisma.admission.findMany({ where: { id: { in: s.admissionIds }, status: "ACTIVE" } });
    await prisma.admission.updateMany({ where: { id: { in: adms.map((a) => a.id) } }, data: { status: "DISCHARGED", dischargeDate: NOW, dischargeSummary: "Discharged home in stable condition." } });
    await prisma.bed.updateMany({ where: { id: { in: adms.map((a) => a.bedId!).filter(Boolean) } }, data: { status: "AVAILABLE" } });
  }
}

async function seedToday(cat: Catalog, staff: Staff, pats: Record<string, any>, antibiotics: Record<string, string>) {
  console.log("📅 Today's live queues");
  const w = new Writer(cat, staff, antibiotics);
  const hmoNameById = Object.fromEntries((await prisma.hmoCompany.findMany()).map((h) => [h.id, h.name]));
  let q = 0;
  const visitIds: string[] = [], encounterIds: string[] = [];
  const hist = async (p: any) => (await prisma.visit.count({ where: { patientId: p.id } })) === 0;

  // Waiting for the nurse (no vitals yet) and waiting for the doctor (vitals done) — visits only.
  const bare: [string, string, number][] = [["emeka", "WAITING_TRIAGE", 12], ["fatima", "WAITING_TRIAGE", 8], ["tunde", "WAITING_TRIAGE", 5], ["grace", "WAITING_DOCTOR", 35], ["ibrahim", "WAITING_DOCTOR", 28], ["ngozi", "WAITING_DOCTOR", 20]];
  const bareVisits: any[] = [], bareVitals: any[] = [];
  for (const [key, status, mins] of bare) {
    const vId = id(); const when = todayMinusMinutes(mins);
    bareVisits.push({ id: vId, patientId: pats[key].id, doctorId: status === "WAITING_DOCTOR" ? staff.doctor.id : null, nurseId: status === "WAITING_DOCTOR" ? staff.nurse.id : null, status, type: "OUTPATIENT", queueNumber: 0, visitDate: when, checkedInById: staff.reception.id, notes: "Demo queue" });
    if (status === "WAITING_DOCTOR") bareVitals.push(w.vitalsFor(vId, addMin(when, 6), staff.nurse.id, key === "grace" ? "htn" : undefined, pats[key].age));
    visitIds.push(vId);
  }

  const staged: { key: string; cond: string; stage: EncounterStage; mins: number; urgency?: string; tests?: string[]; rx?: Rx[] }[] = [
    // completed earlier today — gives today's revenue, results and dispensing
    ...Array.from({ length: 7 }, (_, i) => ({ key: `h${40 + i}`, cond: "", stage: "COMPLETED" as EncounterStage, mins: 300 - i * 25 })),
    // cashier worklist
    { key: "kelechi", cond: "malaria", stage: "WAITING_PAYMENT", mins: 50 },
    { key: "aisha", cond: "uti", stage: "WAITING_PAYMENT", mins: 42 },
    { key: "segun", cond: "typhoid", stage: "WAITING_PAYMENT", mins: 30 },
    // HMO desk
    { key: "blessing", cond: "uti", stage: "HMO_PENDING", mins: 45 },
    { key: "yusuf", cond: "htn", stage: "HMO_PENDING", mins: 25 },
    // laboratory
    { key: "adebayo", cond: "typhoid", stage: "WAITING_RESULTS", mins: 70, tests: ["LAB-FBC", "LABX-MPS", "LAB-WID"] },
    { key: "halima", cond: "uti", stage: "WAITING_RESULTS", mins: 60, tests: ["LAB-URI", "LABX-HCG"] },
    { key: "chinedu", cond: "dm", stage: "WAITING_RESULTS", mins: 55, urgency: "URGENT", tests: ["LAB-FBG", "LABX-LIP", "LAB-UEC"] },
    { key: "musa", cond: "malaria", stage: "WAITING_RESULTS", mins: 15, urgency: "STAT", tests: ["LABX-MPS", "LAB-FBC"] },
    // radiology & ultrasound
    { key: "joy", cond: "anc", stage: "WAITING_RESULTS", mins: 65, tests: ["IMG-OBS"], rx: [] },
    { key: "olumide", cond: "pneumonia", stage: "WAITING_RESULTS", mins: 48, tests: ["IMG-CXR"], rx: [] },
    { key: "zainab", cond: "pid", stage: "WAITING_RESULTS", mins: 38, tests: ["USX-ABP"], rx: [] },
    // pharmacy
    { key: "peter", cond: "malaria", stage: "WAITING_PHARMACY", mins: 40, tests: [] },
    { key: "hauwa", cond: "anaemia", stage: "WAITING_PHARMACY", mins: 33, tests: [] },
    { key: "samuel", cond: "htn", stage: "WAITING_PHARMACY", mins: 22, tests: [] },
  ];
  for (const s of staged) {
    const p = pats[s.key];
    const cond = s.cond ? condByKey[s.cond] : pickCondition(p);
    const res = await w.build({
      patient: p, cond, when: todayMinusMinutes(s.mins + 45), doctor: staff.doctor, nurse: staff.nurse, stage: s.stage, firstVisit: await hist(p), queueNumber: 0,
      urgency: s.urgency, testsOverride: s.tests, rxOverride: s.rx, hmoName: hmoNameById[p.hmoCompanyId], notes: "Demo queue",
    });
    visitIds.push(res.visitId); encounterIds.push(res.encId);
  }
  // queue numbers in arrival order for today
  const allToday = [...bareVisits, ...w.visits].sort((a, b) => a.visitDate - b.visitDate);
  allToday.forEach((v) => (v.queueNumber = ++q));
  await batch("waiting visits", bareVisits, (c) => prisma.visit.createMany({ data: c }));
  await batch("waiting vitals", bareVitals, (c) => prisma.vitalSigns.createMany({ data: c }));
  await w.flush();

  const admissionIds = await seedWards(cat, staff, pats, visitIds, encounterIds);
  const labourId = await seedLabour(cat, staff, pats, visitIds, encounterIds, admissionIds);

  console.log("📆 Upcoming appointments");
  const apptKeys = ["h1", "h3", "h5", "h8", "h13", "h21", "folake", "maryam", "grace", "chioma"];
  await prisma.appointment.createMany({
    data: apptKeys.map((k, i) => ({ patientId: pats[k].id, doctorId: ["folake", "maryam"].includes(k) ? staff.obgyn.id : staff.doctor.id, date: daysAgoAt(-(1 + (i % 7)), 9 + (i % 5), 0), status: i % 3 ? "CONFIRMED" : "PENDING", reason: ["folake", "maryam"].includes(k) ? "Antenatal clinic visit" : pick(["Follow-up review", "Blood pressure review", "Review of results"]) })) as any[],
  });
  return { visitIds, encounterIds, admissionIds, labourId, stagedAt: NOW.toISOString() };
}

async function seedWards(cat: Catalog, staff: Staff, pats: Record<string, any>, visitIds: string[], encounterIds: string[]) {
  console.log("🏨 Active admissions");
  const defs = [
    { key: "kabiru", ward: "General Ward", diag: "Severe Malaria with Prostration", days: 2, rx: [["Artesunate Injection", "2 vials", "BD", "3 days", 6, "IV"], ["Paracetamol", "2 tablets", "TDS", "5 days", 30, "Oral"], ["Dextrose/Saline", "1 bag", "BD", "2 days", 4, "IV"]] as Rx[] },
    { key: "esther", ward: "Female Ward", diag: "Post-Appendicectomy (Day 1)", days: 1, rx: [["Ceftriaxone Injection", "1 vial", "BD", "3 days", 6, "IV"], ["Metronidazole Infusion", "1 bottle", "TDS", "3 days", 9, "IV"], ["Pentazocine Injection", "1 ampoule", "TDS", "2 days", 6, "IM"]] as Rx[] },
    { key: "daniel", ward: "Paediatric Ward", diag: "Acute Gastroenteritis with Moderate Dehydration", days: 1, rx: [["Oral Rehydration Salts", "1 sachet", "QDS", "3 days", 12, "Oral"], ["Zinc Sulphate", "1 tablet", "OD", "10 days", 10, "Oral"]] as Rx[] },
  ];
  const ids: string[] = [];
  for (const d of defs) {
    const p = pats[d.key];
    const bed = await prisma.bed.findFirst({ where: { status: "AVAILABLE", ward: { name: d.ward } }, orderBy: { bedNo: "asc" } });
    const when = daysAgoAt(d.days, 11);
    const visit = await prisma.visit.create({ data: { patientId: p.id, doctorId: staff.doctor.id, nurseId: staff.nurse.id, status: "COMPLETED", type: "INPATIENT", queueNumber: 1, visitDate: when, checkedInById: staff.reception.id, notes: "Demo admission" } });
    const enc = await prisma.encounter.create({ data: { patientId: p.id, visitId: visit.id, doctorId: staff.doctor.id, createdById: staff.doctor.id, type: "INPATIENT", status: "SUBMITTED", consultationPlace: "INPATIENT_WARD", problemList: [d.diag], managementPlan: "Admit, IV therapy, monitor vitals 4-hourly.", submittedAt: when, createdAt: when } as any });
    const adm = await prisma.admission.create({ data: { patientId: p.id, encounterId: enc.id, wardId: bed?.wardId, bedId: bed?.id, admittedById: staff.nurse.id, status: "ACTIVE", admissionDate: when, admissionDiagnosis: d.diag, admissionType: "Emergency" } });
    await prisma.encounter.update({ where: { id: enc.id }, data: { admissionId: adm.id } });
    if (bed) await prisma.bed.update({ where: { id: bed.id }, data: { status: "OCCUPIED" } });
    const rx = await prisma.prescription.create({ data: { encounterId: enc.id, patientId: p.id, doctorId: staff.doctor.id, status: "DISPENSED", createdAt: when } });
    let total = 0; const lines: any[] = [];
    const wardSvc = cat.svc[d.ward === "Paediatric Ward" ? "WARD-PAED" : "WARD-GEN"];
    lines.push({ serviceId: wardSvc.id, description: `Admission Fee - ${d.ward}`, quantity: d.days + 1, unitPrice: wardSvc.price, totalPrice: wardSvc.price * (d.days + 1) });
    for (const [dn, dose, freq, dur, qty, route] of d.rx) {
      const dr = cat.drug[dn]; if (!dr) continue;
      const packs = Math.ceil(qty / dr.cf);
      const line = await prisma.prescriptionLine.create({ data: { prescriptionId: rx.id, drugItemId: dr.id, drugName: `${dr.name} ${dr.strength}`, dose, frequency: freq, duration: dur, quantity: qty, route, dispensedQty: packs, status: "DISPENSED" } });
      await prisma.dispense.create({ data: { prescriptionLineId: line.id, dispensedById: staff.pharmacist.id, quantity: packs, dispensedAt: addMin(when, 60) } });
      await prisma.medicationAdministration.createMany({ data: Array.from({ length: Math.min(3, d.days * 2) }, (_, i) => ({ prescriptionLineId: line.id, administeredById: staff.nurse.id, status: "GIVEN", administeredAt: addMin(when, 120 + i * 720) })) as any[] });
      lines.push({ drugItemId: dr.id, description: `${dr.name} ${dr.strength} ${dose} (${freq} for ${dur}) x${qty}`, quantity: packs, unitPrice: dr.price, totalPrice: dr.price * packs });
    }
    total = lines.reduce((s, l) => s + l.totalPrice, 0);
    const paid = Math.round(total * 0.6 / 1000) * 1000;
    const inv = await prisma.invoice.create({ data: { invoiceNo: nextInvoiceNo(), patientId: p.id, encounterId: enc.id, status: "PARTIAL", totalAmount: total, netAmount: total, paidAmount: paid, balanceDue: total - paid, paymentType: p.paymentType, issuedAt: when, isClearedForInpatient: true, isClearedToQueue: true, lines: { create: lines } } });
    await prisma.payment.create({ data: { invoiceId: inv.id, processedById: staff.cashier.id, amount: paid, method: "POS", receiptNo: nextReceiptNo(), reference: `MNP${randInt(10000000, 99999999)}`, paidAt: addMin(when, 30) } });
    await prisma.inpatientVitals.createMany({ data: Array.from({ length: d.days * 3 + 1 }, (_, i) => ({ admissionId: adm.id, recordedById: pick([staff.nurse.id, staff.midwife.id]), temperature: Number(r(i < 2 ? 38.2 : 36.6, i < 2 ? 39.0 : 37.3)), bloodPressureSystolic: randInt(105, 128), bloodPressureDiastolic: randInt(65, 82), pulseRate: randInt(78, 104), respiratoryRate: randInt(16, 22), spo2: randInt(95, 99), oralFluid: randInt(200, 500), ivFluid: randInt(400, 1000), urineOutput: randInt(300, 700), recordedAt: addMin(when, 60 + i * 360) })) });
    visitIds.push(visit.id); encounterIds.push(enc.id); ids.push(adm.id);
  }
  console.log(`  ✓ ${ids.length} active admissions`);
  return ids;
}

async function seedLabour(cat: Catalog, staff: Staff, pats: Record<string, any>, visitIds: string[], encounterIds: string[], admissionIds: string[]) {
  console.log("👶 Labour ward: one active partograph with alerts, one delivery");
  // ── Amina: active labour, last observation trips FHR + meconium alerts ──
  const amina = pats.amina;
  let booking = await prisma.ancBooking.findFirst({ where: { patientId: amina.id } });
  if (!booking) booking = await createAncBooking(amina, 39, 2, 1, "Dr. Ibrahim Suleiman", null, staff);
  const onset = new Date(NOW.getTime() - 9 * 3600000);
  const active = new Date(NOW.getTime() - 5.5 * 3600000);
  const visit = await prisma.visit.create({ data: { patientId: amina.id, doctorId: staff.obgyn.id, nurseId: staff.midwife.id, status: "COMPLETED", type: "INPATIENT", queueNumber: 1, visitDate: onset, checkedInById: staff.reception.id, notes: "Demo labour" } });
  const enc = await prisma.encounter.create({ data: { patientId: amina.id, visitId: visit.id, doctorId: staff.obgyn.id, createdById: staff.obgyn.id, type: "INPATIENT", status: "SUBMITTED", isObstetric: true, gravida: 2, para: 1, problemList: ["Term pregnancy in active labour"], submittedAt: onset, createdAt: onset } as any });
  const bed = await prisma.bed.findFirst({ where: { status: "AVAILABLE", ward: { name: "Maternity Ward" } }, orderBy: { bedNo: "asc" } });
  const adm = await prisma.admission.create({ data: { patientId: amina.id, encounterId: enc.id, wardId: bed?.wardId, bedId: bed?.id, admittedById: staff.midwife.id, status: "ACTIVE", admissionDate: onset, admissionDiagnosis: "Term pregnancy in active labour", admissionType: "Labour" } });
  if (bed) await prisma.bed.update({ where: { id: bed.id }, data: { status: "OCCUPIED" } });
  const rec = await prisma.labourRecord.create({
    data: {
      patientId: amina.id, ancBookingId: booking.id, admissionId: adm.id, name: `${amina.firstName} ${amina.lastName}`, parity: "G2P1", labourOnsetTime: onset, labourOnsetType: "Spontaneous",
      activeLabourDiagnosisTime: active, romDate: new Date(NOW.getTime() - 3 * 3600000), romTime: new Date(NOW.getTime() - 3 * 3600000), romType: "Spontaneous",
      riskFactors: "None identified at booking", status: "ACTIVE", createdById: staff.midwife.id, attendingMidwifeId: staff.midwife.id, attendingDoctorId: staff.obgyn.id, wardBed: bed ? `Maternity Ward - ${bed.bedNo}` : "Labour Room",
    },
  });
  const obsPlan = [
    { cx: 5, fhr: 142, fluid: "I", c: 3, dur: 35, pulse: 82, sbp: 118, dbp: 74 },
    { cx: 6, fhr: 138, fluid: "C", c: 3, dur: 40, pulse: 84, sbp: 120, dbp: 76 },
    { cx: 6, fhr: 134, fluid: "C", c: 4, dur: 40, pulse: 86, sbp: 122, dbp: 78 },
    { cx: 7, fhr: 126, fluid: "C", c: 4, dur: 45, pulse: 88, sbp: 124, dbp: 80 },
    { cx: 7, fhr: 104, fluid: "M", c: 4, dur: 45, pulse: 94, sbp: 126, dbp: 82 },
  ];
  const past: any[] = [];
  for (let i = 0; i < obsPlan.length; i++) {
    const o = obsPlan[i];
    const t = new Date(active.getTime() + i * 3600000);
    const obs: any = { observationTime: t, hourNumber: i + 1, initials: "CA", cervicalDilatationCm: o.cx, stage: "ACTIVE_FIRST", fetalDescent: 4 - Math.floor(i / 2), fhrBaseline: o.fhr, fhrDeceleration: i === 4 ? "L" : "None", amnioticFluid: i === 0 ? "I" : o.fluid, fetalPosition: "A", caput: "None", moulding: i >= 3 ? "+" : "None", contractionsPer10Min: o.c, contractionDurationSec: o.dur, pulseBpm: o.pulse, systolicBp: o.sbp, diastolicBp: o.dbp, temperatureC: Number(r(36.6, 37.3)), urineProtein: "None", urineAcetone: "None", birthCompanion: "Y", painRelief: "Y", oralFluids: "Y", posture: "MO" };
    const alerts = evaluateAlerts(obs, past, active);
    const saved = await prisma.labourObservation.create({ data: { ...obs, labourRecordId: rec.id, recordedById: staff.midwife.id, alertsTriggered: alerts as any, alertActioned: alerts.length === 0 } });
    if (alerts.length) await prisma.labourAlertLog.createMany({ data: alerts.map((a) => ({ labourRecordId: rec.id, observationId: saved.id, ...a, triggeredAt: t })) });
    past.push(obs);
  }

  // ── Rukayat: delivered yesterday, baby registered, birth certificate issued (created once) ──
  const ruk = pats.rukayat;
  if (!(await prisma.labourRecord.findFirst({ where: { patientId: ruk.id } }))) {
    const bOnset = daysAgoAt(1, 2), bActive = daysAgoAt(1, 5), bDeliv = daysAgoAt(1, 10, 42);
    const rBooking = await createAncBooking(ruk, 39, 1, 0, "Dr. Ibrahim Suleiman", null, staff);
    await prisma.ancBooking.update({ where: { id: rBooking.id }, data: { status: "DELIVERED" } });
    const rVisit = await prisma.visit.create({ data: { patientId: ruk.id, doctorId: staff.obgyn.id, nurseId: staff.midwife.id, status: "COMPLETED", type: "INPATIENT", queueNumber: 1, visitDate: bOnset, checkedOutAt: addMin(bDeliv, 600), checkedInById: staff.reception.id } });
    const rEnc = await prisma.encounter.create({ data: { patientId: ruk.id, visitId: rVisit.id, doctorId: staff.obgyn.id, createdById: staff.obgyn.id, type: "INPATIENT", status: "LOCKED", isObstetric: true, gravida: 1, para: 0, problemList: ["Spontaneous vaginal delivery"], submittedAt: bOnset, lockedAt: bDeliv, createdAt: bOnset } as any });
    const rec2 = await prisma.labourRecord.create({ data: { patientId: ruk.id, ancBookingId: rBooking.id, name: `${ruk.firstName} ${ruk.lastName}`, parity: "G1P0", labourOnsetTime: bOnset, labourOnsetType: "Spontaneous", activeLabourDiagnosisTime: bActive, romType: "Spontaneous", status: "DELIVERED", deliveryTime: bDeliv, createdById: staff.midwife.id, attendingMidwifeId: staff.midwife.id, attendingDoctorId: staff.obgyn.id, wardBed: "Labour Room" } });
    for (let i = 0; i < 5; i++) {
      await prisma.labourObservation.create({ data: { labourRecordId: rec2.id, observationTime: new Date(bActive.getTime() + i * 3600000), hourNumber: i + 1, initials: "CA", recordedById: staff.midwife.id, cervicalDilatationCm: Math.min(10, 5 + i + (i > 2 ? 1 : 0)), stage: i === 4 ? "SECOND" : "ACTIVE_FIRST", fhrBaseline: randInt(132, 148), fhrDeceleration: "None", amnioticFluid: "C", contractionsPer10Min: 4, contractionDurationSec: 45, pulseBpm: randInt(78, 90), systolicBp: randInt(110, 124), diastolicBp: randInt(70, 80), temperatureC: 36.8, alertsTriggered: [], alertActioned: true } });
    }
    const baby = await prisma.patient.create({ data: { hospitalNumber: nextHospitalNo(), legacyHospitalNumber: "PITCH-BABY-001", firstName: "Baby of Rukayat", lastName: "Salami", dob: bDeliv, gender: "FEMALE", phone: ruk.phone, address: ruk.address, city: "Abuja", state: "FCT", nextOfKinFirstName: "Rukayat", nextOfKinLastName: "Salami", nextOfKinRelationship: "Mother", registeredById: staff.reception.id } });
    await prisma.labourDeliveryOutcome.create({ data: { labourRecordId: rec2.id, deliveryDatetime: bDeliv, modeOfDelivery: "Spontaneous Vaginal Delivery", deliveredById: staff.midwife.id, secondStageDurationMin: 25, thirdStageManagement: "Active management (Oxytocin 10IU IM)", placentaDeliveryTime: addMin(bDeliv, 8), bloodLossMl: 250, perineum: "Intact", babyPatientId: baby.id, babyBirthWeightG: 3200, babySex: "Female", babyApgar1Min: 8, babyApgar5Min: 9, babyResuscitation: false, babyOutcome: "Live Birth", immediatePostnatalBp: "118/76", immediatePostnatalPulse: 84 } });
    await prisma.birthCertificate.create({ data: { certificateNo: `BC/${YEAR}/${randInt(1000, 9999)}`, motherPatientId: ruk.id, childName: "Baby of Rukayat Salami", dateOfBirth: bDeliv, timeOfBirth: "10:42", sex: "Female", birthWeightKg: 3.2, fatherName: "Abdulrasheed Salami", motherName: "Rukayat Salami", deliveryMode: "Spontaneous Vaginal Delivery", placeOfBirth: "Sample Specialist Hospital, Maternity Ward", attendingDoctorId: staff.obgyn.id, issuedById: staff.obgyn.id } });
    const lines = [
      { serviceId: cat.svc["LAB-DEL"].id, description: cat.svc["LAB-DEL"].name, quantity: 1, unitPrice: cat.svc["LAB-DEL"].price, totalPrice: cat.svc["LAB-DEL"].price },
      { serviceId: cat.svc["WARD-MAT"].id, description: "Admission Fee - Maternity Ward", quantity: 2, unitPrice: cat.svc["WARD-MAT"].price, totalPrice: cat.svc["WARD-MAT"].price * 2 },
      { drugItemId: cat.drug["Oxytocin"].id, description: "Oxytocin 10IU/ml 1 ampoule (STAT) x1", quantity: 1, unitPrice: cat.drug["Oxytocin"].price, totalPrice: cat.drug["Oxytocin"].price },
    ];
    const total = lines.reduce((s, l) => s + l.totalPrice, 0);
    const inv = await prisma.invoice.create({ data: { invoiceNo: nextInvoiceNo(), patientId: ruk.id, encounterId: rEnc.id, status: "PAID", totalAmount: total, netAmount: total, paidAmount: total, balanceDue: 0, paymentType: ruk.paymentType, issuedAt: bDeliv, paidAt: addMin(bDeliv, 300), isClearedToQueue: true, isClearedForInpatient: true, lines: { create: lines } } });
    await prisma.payment.create({ data: { invoiceId: inv.id, processedById: staff.cashier.id, amount: total, method: "BANK_TRANSFER", receiptNo: nextReceiptNo(), reference: `MNP${randInt(10000000, 99999999)}`, paidAt: addMin(bDeliv, 300) } });
  }
  visitIds.push(visit.id); encounterIds.push(enc.id); admissionIds.push(adm.id);
  return rec.id;
}

// ═════════════════════════════════════════════════════════════════════════════
async function tidyStaleQueues() {
  // Old sample-seed items sitting PENDING for days clutter the pharmacy queue on camera.
  const cutoff = new Date(NOW.getTime() - 3 * 86400000);
  const rx = await prisma.prescription.updateMany({ where: { status: "PENDING", createdAt: { lt: cutoff } }, data: { status: "CANCELLED" } });
  await prisma.prescriptionLine.updateMany({ where: { status: "PENDING", prescription: { status: "CANCELLED" } }, data: { status: "CANCELLED" } });
  const inv = await prisma.investigation.updateMany({ where: { status: "PENDING", createdAt: { lt: cutoff } }, data: { status: "CANCELLED" } });
  console.log(`🧹 Cancelled stale pending items older than 3 days: ${rx.count} prescriptions, ${inv.count} investigations`);
}

async function main() {
  console.log(`🌱 Pitch demo seed ${TODAY_ONLY ? "(today's queues only)" : "(full)"}`);
  // Second line of defence after the host allowlist: the connected DB must identify itself
  // as the sample hospital. Read-only check — nothing is written before this passes.
  console.log(`   target database: ${SAMPLE_DB_HOST}`);
  const nameSetting = await prisma.appSetting.findUnique({ where: { key: "HOSPITAL_NAME" } });
  if (nameSetting?.value !== SAMPLE_HOSPITAL_NAME) {
    throw new Error(`Refusing to run: this database's hospital name is "${nameSetting?.value ?? "(not set)"}", not "${SAMPLE_HOSPITAL_NAME}".`);
  }
  console.log(`   ✓ confirmed: ${SAMPLE_HOSPITAL_NAME}\n`);
  if (CHECK_ONLY) return;
  await loadCounters();
  const stateRow = await prisma.appSetting.findUnique({ where: { key: STATE_KEY } });
  const state = stateRow ? JSON.parse(stateRow.value) : {};

  const staff = await seedStaff();
  const cat = TODAY_ONLY ? await (async () => {
    const svc: Catalog["svc"] = {}; for (const s of await prisma.service.findMany()) if (s.code) svc[s.code] = { id: s.id, name: s.name, price: Number(s.price), category: s.category };
    const drug: Catalog["drug"] = {}; for (const d of await prisma.drugItem.findMany()) { const v = { id: d.id, name: d.genericName, strength: d.strength || "", price: Number(d.sellingPrice || 0), cf: d.conversionFactor || 1 }; drug[`${d.genericName} ${d.strength}`] = v; if (!drug[d.genericName] || d.strength !== "10mg") drug[d.genericName] = v; }
    return { svc, drug };
  })() : await seedCatalog();
  const antibiotics = Object.fromEntries((await prisma.antibiotic.findMany()).map((a) => [a.name, a.id]));
  const pats = await seedPatients(staff);

  if (!TODAY_ONLY) await tidyStaleQueues();
  if (!state.historySeededAt && !TODAY_ONLY) {
    await seedHistory(cat, staff, pats, antibiotics);
    state.historySeededAt = NOW.toISOString();
    await prisma.appSetting.upsert({ where: { key: STATE_KEY }, update: { value: JSON.stringify(state) }, create: { key: STATE_KEY, value: JSON.stringify(state) } });
  } else if (!TODAY_ONLY) console.log("📚 History already seeded — skipping");

  await retirePreviousStage(state);
  state.today = await seedToday(cat, staff, pats, antibiotics);
  await prisma.appSetting.upsert({ where: { key: STATE_KEY }, update: { value: JSON.stringify(state) }, create: { key: STATE_KEY, value: JSON.stringify(state) } });

  console.log("\n🎉 Done. Demo logins (password " + DEMO_PASSWORD + "):");
  for (const s of STAFF) console.log(`  ${s.role.padEnd(15)} ${s.email.padEnd(28)} ${s.first} ${s.last}`);
  console.log(`\n  Star patient: Chioma Eze — ${pats.chioma.hospitalNumber} (Reliance HMO)`);
}

main().catch((e) => { console.error("❌", e); process.exit(1); }).finally(() => prisma.$disconnect());
