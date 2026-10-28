/**
 * Comprehensive fake-data seed for the "sample" demo branch.
 * Builds the full dataset in memory with pre-generated UUIDs, then writes it
 * in a small number of createMany batches (each retried on transient
 * connection drops) to minimize round trips to the DB.
 */
import { PrismaClient, UserRole, ServiceCategory, DrugForm, Gender, PaymentType, VisitStatus, EncounterType, EncounterStatus, PrescriptionStatus, InvestigationStatus, InvoiceStatus, PaymentMethod, AdmissionStatus, AppointmentStatus, BedStatus, InsuranceClaimStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";

const prisma = new PrismaClient();

// ── retry helper ─────────────────────────────────────────────────────────────
async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 8): Promise<T> {
  let lastErr: any;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e: any) {
      lastErr = e;
      const msg = e?.message || "";
      const transient = msg.includes("Can't reach database server") || msg.includes("P1001") || msg.includes("connection");
      if (!transient || i === attempts) throw e;
      const delay = Math.min(2000 * i, 10000);
      console.log(`  ⏳ ${label}: transient connection error, retry ${i}/${attempts} in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

// ── small utils ──────────────────────────────────────────────────────────────
function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }
function pickN<T>(arr: T[], n: number): T[] {
  const copy = [...arr];
  const out: T[] = [];
  for (let i = 0; i < n && copy.length; i++) out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  return out;
}
function randInt(min: number, max: number) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function daysAgo(n: number) { const d = new Date(); d.setDate(d.getDate() - n); return d; }
function daysFromNow(n: number) { const d = new Date(); d.setDate(d.getDate() + n); return d; }
function yearsAgo(n: number) { const d = new Date(); d.setFullYear(d.getFullYear() - n); d.setMonth(randInt(0, 11)); d.setDate(randInt(1, 28)); return d; }
function pad(n: number, len = 6) { return String(n).padStart(len, "0"); }
function slug(s: string) { return s.toLowerCase().replace(/[^a-z]/g, ""); }

const YEAR = 2026;

async function main() {
  console.log("🌱 Seeding fake sample data...\n");

  // ── Name pools (Northern Nigeria — Borno/Yobe region, matching hospital's real patient mix) ──
  const maleFirst = ["Mohammed", "Ibrahim", "Mustapha", "Ali", "Bukar", "Modu", "Abba", "Umar", "Kolo", "Baba", "Musa", "Goni", "Alhaji", "Yusuf", "Aliyu", "Salihu", "Adamu", "Grema", "Sani", "Dauda", "Peter", "John", "Emmanuel", "Ahmed"];
  const femaleFirst = ["Fatima", "Zainab", "Aisha", "Amina", "Hauwa", "Maryam", "Falmata", "Yagana", "Hafsat", "Sumayyah", "Bintu", "Nada", "Khadija", "Halima", "Rukayya", "Mary", "Ruth", "Grace", "Blessing", "Hadiza", "Asma'u", "Zara"];
  const surnames = ["Mustapha", "Bukar", "Goni", "Modu", "Kolo", "Grema", "Shettima", "Alhaji", "Musa", "Gana", "Kwayabura", "Jidda", "Al-Amin", "Kyari", "Bulama", "Abba", "Donald", "Maxwell", "Dauda", "Ibrahim", "Ahmadu", "Sadiq", "Umara"];

  function fakeName(gender: "MALE" | "FEMALE") {
    const first = gender === "MALE" ? pick(maleFirst) : pick(femaleFirst);
    const last = `${pick(surnames)}${Math.random() < 0.3 ? " " + pick(surnames) : ""}`;
    return { first, last };
  }

  const streets = ["Baga Road", "Bama Road", "Damboa Road", "Airport Road", "Post Office Road", "GRA", "Custom House Road", "Shehuri North", "Old Maiduguri Road", "Ngala Road"];

  // ═════════════════════════════════════════════════════════════════════════
  // 1. USERS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("👤 Building users...");
  const staffPasswordHash = await bcrypt.hash("Password@123", 12);
  const adminPasswordHash = await bcrypt.hash("Admin@1234", 12);
  const propPasswordHash = await bcrypt.hash("Owner@1234", 12);

  type UserSeed = { id: string; staffId: string; email: string; passwordHash: string; firstName: string; lastName: string; role: UserRole; phone: string; canApproveFinance?: boolean };
  const users: UserSeed[] = [];
  const usedEmails = new Set<string>();

  function addUser(role: UserRole, prefix: string, seq: number, gender: "MALE" | "FEMALE", canApproveFinance = false) {
    const { first, last } = fakeName(gender);
    let email = `${slug(first)}.${slug(last.split(" ")[0])}@emr.hospital`;
    let n = 1;
    while (usedEmails.has(email)) { email = `${slug(first)}.${slug(last.split(" ")[0])}${n++}@emr.hospital`; }
    usedEmails.add(email);
    const u: UserSeed = {
      id: randomUUID(),
      staffId: `${prefix}-${pad(seq, 3)}`,
      email,
      passwordHash: staffPasswordHash,
      firstName: first,
      lastName: last,
      role,
      phone: `080${randInt(10000000, 99999999)}`,
      canApproveFinance,
    };
    users.push(u);
    return u;
  }

  users.push({ id: randomUUID(), staffId: "ADM-001", email: "admin@emr.hospital", passwordHash: adminPasswordHash, firstName: "System", lastName: "Administrator", role: UserRole.ADMIN, phone: "08030000001", canApproveFinance: true });
  const proprietor = { id: randomUUID(), staffId: "OWN-001", email: "proprietor@emr.hospital", passwordHash: propPasswordHash, firstName: "Hospital", lastName: "Proprietor", role: UserRole.PROPRIETOR, phone: "08030000002", canApproveFinance: true };
  users.push(proprietor);

  const doctors = [1, 2, 3, 4].map((i) => addUser(UserRole.DOCTOR, "DOC", i, i % 2 === 0 ? "FEMALE" : "MALE"));
  const nurses = [1, 2, 3, 4, 5].map((i) => addUser(UserRole.NURSE, "NUR", i, "FEMALE"));
  const pharmacists = [1, 2].map((i) => addUser(UserRole.PHARMACIST, "PHM", i, i === 1 ? "MALE" : "FEMALE"));
  const pharmacyTechs = [1].map((i) => addUser(UserRole.PHARMACY_TECH, "PHT", i, "MALE"));
  const receptionists = [1, 2].map((i) => addUser(UserRole.RECEPTIONIST, "REC", i, "FEMALE"));
  const cashiers = [1, 2].map((i) => addUser(UserRole.CASHIER, "CSH", i, "FEMALE"));
  const accountants = [1].map((i) => addUser(UserRole.ACCOUNTANT, "ACC", i, "MALE", true));
  const labTechs = [1, 2].map((i) => addUser(UserRole.LAB_TECHNICIAN, "LAB", i, "MALE"));
  const labScientists = [1].map((i) => addUser(UserRole.LAB_SCIENTIST, "LSC", i, "MALE"));
  const radiologists = [1].map((i) => addUser(UserRole.RADIOLOGIST, "RAD", i, "MALE"));

  await withRetry("users", () => prisma.user.createMany({ data: users }));
  console.log(`  ✅ ${users.length} users`);

  // ═════════════════════════════════════════════════════════════════════════
  // 2. HMO / CORPORATE / FAMILY payer entities
  // ═════════════════════════════════════════════════════════════════════════
  console.log("🏥 Building payer entities...");
  const hmoCompanies = ["Reliance HMO", "Hygeia HMO", "AXA Mansard Health", "NHIS"].map((name) => ({
    id: randomUUID(), name, whatsappNumber: `080${randInt(10000000, 99999999)}`, contactEmail: `${slug(name)}@example-hmo.com`, isActive: true,
  }));
  await withRetry("hmoCompanies", () => prisma.hmoCompany.createMany({ data: hmoCompanies }));

  const corporateOrgs = ["Borno State Civil Service", "Maiduguri Flour Mills Ltd"].map((name) => ({
    id: randomUUID(), name, contactPhone: `080${randInt(10000000, 99999999)}`, contactEmail: `${slug(name)}@example-corp.com`, creditLimit: 500000, isActive: true,
  }));
  await withRetry("corporateOrgs", () => prisma.corporateOrganization.createMany({ data: corporateOrgs }));

  const familyProfiles = ["Mustapha Family", "Bukar Family", "Ibrahim Family"].map((familyName) => ({
    id: randomUUID(), familyName, contactPhone: `080${randInt(10000000, 99999999)}`, creditLimit: 200000, accountBalance: randInt(5000, 80000),
  }));
  await withRetry("familyProfiles", () => prisma.familyProfile.createMany({ data: familyProfiles }));
  console.log(`  ✅ ${hmoCompanies.length} HMOs, ${corporateOrgs.length} corporate accounts, ${familyProfiles.length} family accounts`);

  // ═════════════════════════════════════════════════════════════════════════
  // 3. PATIENTS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("🧑‍🤝‍🧑 Building patients...");
  type PatientSeed = { id: string; hospitalNumber: string; firstName: string; lastName: string; dob: Date; gender: Gender; phone: string; address: string; city: string; state: string; paymentType: PaymentType; hmoCompanyId: string | null; familyProfileId: string | null; corporateOrganizationId: string | null; registeredById: string; nextOfKinFirstName: string; nextOfKinLastName: string; nextOfKinPhone: string; nextOfKinRelationship: string; };
  const patients: PatientSeed[] = [];
  const relationships = ["Spouse", "Father", "Mother", "Sibling", "Son", "Daughter"];
  const PATIENT_COUNT = 80;

  for (let i = 1; i <= PATIENT_COUNT; i++) {
    const gender: Gender = Math.random() < 0.55 ? Gender.FEMALE : Gender.MALE;
    const { first, last } = fakeName(gender === Gender.FEMALE ? "FEMALE" : "MALE");
    const roll = Math.random();
    let paymentType: PaymentType = PaymentType.OUT_OF_POCKET;
    let hmoCompanyId: string | null = null;
    let familyProfileId: string | null = null;
    let corporateOrganizationId: string | null = null;
    if (roll < 0.15) { paymentType = PaymentType.INSURANCE; hmoCompanyId = pick(hmoCompanies).id; }
    else if (roll < 0.22) { paymentType = PaymentType.FAMILY_DEFERRED; familyProfileId = pick(familyProfiles).id; }
    else if (roll < 0.27) { paymentType = PaymentType.CORPORATE_DEFERRED; corporateOrganizationId = pick(corporateOrgs).id; }

    const nok = fakeName(Math.random() < 0.5 ? "MALE" : "FEMALE");
    patients.push({
      id: randomUUID(),
      hospitalNumber: `EMR-${YEAR}-${pad(i)}`,
      firstName: first,
      lastName: last,
      dob: yearsAgo(randInt(1, 85)),
      gender,
      phone: `080${randInt(10000000, 99999999)}`,
      address: `${randInt(1, 99)} ${pick(streets)}`,
      city: "Maiduguri",
      state: "Borno",
      paymentType,
      hmoCompanyId,
      familyProfileId,
      corporateOrganizationId,
      registeredById: pick(receptionists).id,
      nextOfKinFirstName: nok.first,
      nextOfKinLastName: nok.last,
      nextOfKinPhone: `080${randInt(10000000, 99999999)}`,
      nextOfKinRelationship: pick(relationships),
    });
  }
  await withRetry("patients", () => prisma.patient.createMany({ data: patients }));
  console.log(`  ✅ ${patients.length} patients`);

  // ═════════════════════════════════════════════════════════════════════════
  // 4. SERVICES
  // ═════════════════════════════════════════════════════════════════════════
  console.log("💵 Building services...");
  const serviceDefs = [
    { name: "New Patient Consultation", code: "CONS-NEW", category: ServiceCategory.CONSULTATION, price: 5000 },
    { name: "Follow-up Consultation", code: "CONS-FUP", category: ServiceCategory.CONSULTATION, price: 3000 },
    { name: "Emergency Consultation", code: "CONS-EMR", category: ServiceCategory.CONSULTATION, price: 8000 },
    { name: "Full Blood Count (FBC)", code: "LAB-FBC", category: ServiceCategory.INVESTIGATION, price: 3500 },
    { name: "ESR / CRP", code: "LAB-ESR", category: ServiceCategory.INVESTIGATION, price: 2500 },
    { name: "Urea, Electrolytes & Creatinine", code: "LAB-UEC", category: ServiceCategory.INVESTIGATION, price: 6000 },
    { name: "Liver Function Tests", code: "LAB-LFT", category: ServiceCategory.INVESTIGATION, price: 6500 },
    { name: "Urinalysis", code: "LAB-URI", category: ServiceCategory.INVESTIGATION, price: 1500 },
    { name: "Random Blood Glucose", code: "LAB-RBG", category: ServiceCategory.INVESTIGATION, price: 1000 },
    { name: "Fasting Blood Glucose", code: "LAB-FBG", category: ServiceCategory.INVESTIGATION, price: 1000 },
    { name: "Blood Culture", code: "LAB-BCU", category: ServiceCategory.INVESTIGATION, price: 8000 },
    { name: "Malaria Rapid Test", code: "LAB-MAL", category: ServiceCategory.INVESTIGATION, price: 1500 },
    { name: "HIV Test", code: "LAB-HIV", category: ServiceCategory.INVESTIGATION, price: 2000 },
    { name: "Coagulation Profile", code: "LAB-COA", category: ServiceCategory.INVESTIGATION, price: 5000 },
    { name: "Typhoid Test (Widal)", code: "LAB-WID", category: ServiceCategory.INVESTIGATION, price: 2500 },
    { name: "Chest X-Ray", code: "IMG-CXR", category: ServiceCategory.INVESTIGATION, price: 5000 },
    { name: "Abdominal Ultrasound", code: "IMG-AUS", category: ServiceCategory.INVESTIGATION, price: 10000 },
    { name: "Obstetric Ultrasound", code: "IMG-OBS", category: ServiceCategory.INVESTIGATION, price: 12000 },
    { name: "ECG", code: "PROC-ECG", category: ServiceCategory.PROCEDURE, price: 3500 },
    { name: "IV Line Insertion", code: "PROC-IVL", category: ServiceCategory.PROCEDURE, price: 2000 },
    { name: "Wound Dressing", code: "PROC-WD", category: ServiceCategory.PROCEDURE, price: 1500 },
    { name: "Suturing", code: "PROC-SUT", category: ServiceCategory.SURGICAL_PROCEDURE, price: 5000 },
    { name: "Ward Admission (per day)", code: "WARD-GEN", category: ServiceCategory.WARD, price: 8000 },
    { name: "ICU Bed (per day)", code: "WARD-ICU", category: ServiceCategory.WARD, price: 25000 },
    { name: "Maternity Bed (per day)", code: "WARD-MAT", category: ServiceCategory.WARD, price: 10000 },
    { name: "Nursing Care", code: "NURS-GEN", category: ServiceCategory.NURSING, price: 2000 },
    { name: "ANC Booking", code: "ANC-BK", category: ServiceCategory.ANC, price: 5000 },
    { name: "ANC Follow-up Visit", code: "ANC-FUP", category: ServiceCategory.ANC, price: 2500 },
    { name: "Normal Delivery", code: "LAB-DEL", category: ServiceCategory.LABOUR, price: 30000 },
  ];
  const services = serviceDefs.map((s) => ({ id: randomUUID(), ...s, isActive: true }));
  await withRetry("services", () => prisma.service.createMany({ data: services }));
  const svc = (code: string) => services.find((s) => s.code === code)!;
  console.log(`  ✅ ${services.length} services`);

  // ═════════════════════════════════════════════════════════════════════════
  // 5. DRUGS + STOCK
  // ═════════════════════════════════════════════════════════════════════════
  console.log("💊 Building drug catalog + stock...");
  const drugDefs = [
    { genericName: "Paracetamol", form: DrugForm.TABLET, strength: "500mg", unit: "tablet", minimumStock: 500, sellingPrice: 20 },
    { genericName: "Amoxicillin", form: DrugForm.CAPSULE, strength: "500mg", unit: "capsule", minimumStock: 200, sellingPrice: 50 },
    { genericName: "Metronidazole", form: DrugForm.TABLET, strength: "400mg", unit: "tablet", minimumStock: 200, sellingPrice: 30 },
    { genericName: "Ibuprofen", form: DrugForm.TABLET, strength: "400mg", unit: "tablet", minimumStock: 300, sellingPrice: 25 },
    { genericName: "Omeprazole", form: DrugForm.CAPSULE, strength: "20mg", unit: "capsule", minimumStock: 150, sellingPrice: 60 },
    { genericName: "Amlodipine", form: DrugForm.TABLET, strength: "5mg", unit: "tablet", minimumStock: 100, sellingPrice: 45 },
    { genericName: "Lisinopril", form: DrugForm.TABLET, strength: "10mg", unit: "tablet", minimumStock: 100, sellingPrice: 55 },
    { genericName: "Metformin", form: DrugForm.TABLET, strength: "500mg", unit: "tablet", minimumStock: 200, sellingPrice: 35 },
    { genericName: "Artemether/Lumefantrine", brandName: "Coartem", form: DrugForm.TABLET, strength: "20/120mg", unit: "tablet", minimumStock: 100, sellingPrice: 150 },
    { genericName: "Ciprofloxacin", form: DrugForm.TABLET, strength: "500mg", unit: "tablet", minimumStock: 150, sellingPrice: 70 },
    { genericName: "Normal Saline 0.9%", form: DrugForm.IV_FLUID, strength: "1000ml", unit: "bag", minimumStock: 50, sellingPrice: 800 },
    { genericName: "Ringer's Lactate", form: DrugForm.IV_FLUID, strength: "1000ml", unit: "bag", minimumStock: 50, sellingPrice: 850 },
    { genericName: "Diazepam", form: DrugForm.INJECTION, strength: "10mg/2ml", unit: "ampoule", minimumStock: 30, sellingPrice: 300 },
    { genericName: "Morphine", form: DrugForm.INJECTION, strength: "10mg/ml", unit: "ampoule", minimumStock: 20, sellingPrice: 500 },
    { genericName: "Oxytocin", form: DrugForm.INJECTION, strength: "10IU/ml", unit: "ampoule", minimumStock: 30, sellingPrice: 400 },
    { genericName: "Vitamin B Complex", form: DrugForm.SYRUP, strength: "100ml", unit: "bottle", minimumStock: 80, sellingPrice: 600 },
    { genericName: "Folic Acid", form: DrugForm.TABLET, strength: "5mg", unit: "tablet", minimumStock: 300, sellingPrice: 15 },
    { genericName: "Ferrous Sulphate", form: DrugForm.TABLET, strength: "200mg", unit: "tablet", minimumStock: 300, sellingPrice: 15 },
  ];
  const drugItems = drugDefs.map((d) => ({ id: randomUUID(), ...d }));
  await withRetry("drugItems", () => prisma.drugItem.createMany({ data: drugItems }));
  const storeStock = drugItems.map((d) => ({ id: randomUUID(), drugItemId: d.id, quantity: randInt(300, 2000) }));
  const shopStock = drugItems.map((d) => ({ id: randomUUID(), drugItemId: d.id, quantity: randInt(30, 400) }));
  await withRetry("storeStock", () => prisma.storeStock.createMany({ data: storeStock }));
  await withRetry("shopStock", () => prisma.shopStock.createMany({ data: shopStock }));
  console.log(`  ✅ ${drugItems.length} drugs with store & shop stock`);

  // ═════════════════════════════════════════════════════════════════════════
  // 6. WARDS + BEDS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("🛏️  Building wards & beds...");
  const wardDefs = [
    { name: "General Ward", beds: ["A1", "A2", "A3", "A4", "A5", "A6"] },
    { name: "Female Ward", beds: ["B1", "B2", "B3", "B4"] },
    { name: "Maternity Ward", beds: ["C1", "C2", "C3", "C4"] },
    { name: "Paediatric Ward", beds: ["D1", "D2", "D3", "D4"] },
    { name: "ICU", beds: ["ICU-1", "ICU-2", "ICU-3"] },
  ];
  const wards = wardDefs.map((w) => ({ id: randomUUID(), name: w.name }));
  await withRetry("wards", () => prisma.ward.createMany({ data: wards }));
  const beds: { id: string; bedNo: string; wardId: string; status: BedStatus }[] = [];
  wardDefs.forEach((w, idx) => {
    w.beds.forEach((bedNo) => beds.push({ id: randomUUID(), bedNo, wardId: wards[idx].id, status: BedStatus.AVAILABLE }));
  });
  await withRetry("beds", () => prisma.bed.createMany({ data: beds }));
  console.log(`  ✅ ${wards.length} wards, ${beds.length} beds`);

  // ═════════════════════════════════════════════════════════════════════════
  // 7. VISITS + VITALS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("🚶 Building visits & vitals...");
  const visitPatients = pickN(patients, 60);
  const visitStatuses = [VisitStatus.WAITING_TRIAGE, VisitStatus.WAITING_DOCTOR, VisitStatus.WITH_DOCTOR, VisitStatus.WAITING_RESULTS, VisitStatus.WAITING_PHARMACY, VisitStatus.WAITING_PAYMENT, VisitStatus.COMPLETED, VisitStatus.COMPLETED, VisitStatus.COMPLETED];

  type VisitSeed = { id: string; patientId: string; doctorId: string | null; nurseId: string | null; status: VisitStatus; type: EncounterType; queueNumber: number; visitDate: Date; checkedOutAt: Date | null; };
  const visits: VisitSeed[] = [];
  const dayCounters: Record<string, number> = {};

  for (const patient of visitPatients) {
    const numVisits = Math.random() < 0.2 ? 2 : 1;
    for (let v = 0; v < numVisits; v++) {
      const daysBack = randInt(0, 13);
      const visitDate = daysAgo(daysBack);
      const dayKey = visitDate.toISOString().slice(0, 10);
      dayCounters[dayKey] = (dayCounters[dayKey] || 0) + 1;
      const status = daysBack === 0 ? pick(visitStatuses) : VisitStatus.COMPLETED;
      const type = Math.random() < 0.08 ? EncounterType.EMERGENCY : Math.random() < 0.1 ? EncounterType.INPATIENT : EncounterType.OUTPATIENT;
      visits.push({
        id: randomUUID(),
        patientId: patient.id,
        doctorId: status === VisitStatus.WAITING_TRIAGE ? null : pick(doctors).id,
        nurseId: pick(nurses).id,
        status,
        type,
        queueNumber: dayCounters[dayKey],
        visitDate,
        checkedOutAt: status === VisitStatus.COMPLETED ? new Date(visitDate.getTime() + 1000 * 60 * randInt(30, 240)) : null,
      });
    }
  }
  await withRetry("visits", () => prisma.visit.createMany({ data: visits }));

  const vitalsEligible = visits.filter((v) => v.status !== VisitStatus.WAITING_TRIAGE);
  const vitals = vitalsEligible.map((v) => ({
    id: randomUUID(),
    visitId: v.id,
    recordedById: v.nurseId!,
    temperature: parseFloat((36 + Math.random() * 2.5).toFixed(1)),
    bloodPressureSystolic: randInt(100, 150),
    bloodPressureDiastolic: randInt(60, 95),
    pulseRate: randInt(60, 110),
    respiratoryRate: randInt(14, 24),
    spo2: randInt(93, 100),
    weight: parseFloat((40 + Math.random() * 50).toFixed(1)),
    height: parseFloat((1.4 + Math.random() * 0.5).toFixed(2)),
    painScore: randInt(0, 5),
    recordedAt: v.visitDate,
  }));
  await withRetry("vitals", () => prisma.vitalSigns.createMany({ data: vitals }));
  console.log(`  ✅ ${visits.length} visits, ${vitals.length} vital sign records`);

  // ═════════════════════════════════════════════════════════════════════════
  // 8. ENCOUNTERS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("📋 Building encounters...");
  const complaints = [
    { chief: "Fever and chills for 3 days", diag: "Malaria" },
    { chief: "Persistent cough and catarrh", diag: "Upper Respiratory Tract Infection" },
    { chief: "Burning sensation on urination", diag: "Urinary Tract Infection" },
    { chief: "Abdominal pain and vomiting", diag: "Gastroenteritis" },
    { chief: "Headache and dizziness", diag: "Hypertension" },
    { chief: "Joint pains", diag: "Osteoarthritis" },
    { chief: "Fever, headache and joint pains for 1 week", diag: "Typhoid Fever" },
    { chief: "Routine antenatal review", diag: "Antenatal Care - Booking" },
    { chief: "Cough with chest pain", diag: "Community Acquired Pneumonia" },
    { chief: "Increased thirst and urination", diag: "Diabetes Mellitus Type 2" },
    { chief: "Lower abdominal pain, offensive discharge", diag: "Pelvic Inflammatory Disease" },
    { chief: "Road traffic accident with limb injury", diag: "Closed Fracture, Left Tibia" },
    { chief: "Skin rash and itching", diag: "Allergic Dermatitis" },
    { chief: "Follow-up for hypertension management", diag: "Essential Hypertension - Stable" },
  ];

  const encounterEligibleStatuses: VisitStatus[] = [VisitStatus.WITH_DOCTOR, VisitStatus.WAITING_RESULTS, VisitStatus.WAITING_PHARMACY, VisitStatus.WAITING_PAYMENT, VisitStatus.COMPLETED];
  const encounterEligibleVisits = visits.filter((v) => encounterEligibleStatuses.includes(v.status));
  type EncounterSeed = { id: string; patientId: string; visitId: string; doctorId: string; createdById: string; type: EncounterType; status: EncounterStatus; presentingComplaints: any; problemList: any; differentialDiagnoses: any; managementPlan: string; submittedAt: Date | null; lockedAt: Date | null; createdAt: Date; };
  const encounters: EncounterSeed[] = [];
  const visitToPatient: Record<string, string> = {};
  visits.forEach((v) => { visitToPatient[v.id] = v.patientId; });

  for (const visit of encounterEligibleVisits) {
    const c = pick(complaints);
    const isLocked = visit.status === VisitStatus.COMPLETED && Math.random() < 0.8;
    encounters.push({
      id: randomUUID(),
      patientId: visit.patientId,
      visitId: visit.id,
      doctorId: visit.doctorId!,
      createdById: visit.doctorId!,
      type: visit.type,
      status: isLocked ? EncounterStatus.LOCKED : Math.random() < 0.7 ? EncounterStatus.SUBMITTED : EncounterStatus.DRAFT,
      presentingComplaints: { chiefComplaint: c.chief },
      problemList: [c.diag],
      differentialDiagnoses: [c.diag],
      managementPlan: `Manage as ${c.diag}. Review in ${randInt(3, 14)} days if symptoms persist.`,
      submittedAt: isLocked || Math.random() < 0.7 ? visit.visitDate : null,
      lockedAt: isLocked ? new Date(visit.visitDate.getTime() + 1000 * 60 * 60) : null,
      createdAt: visit.visitDate,
    });
  }
  await withRetry("encounters", () => prisma.encounter.createMany({ data: encounters }));
  console.log(`  ✅ ${encounters.length} encounters`);

  // ═════════════════════════════════════════════════════════════════════════
  // 9. PRESCRIPTIONS + LINES + DISPENSES
  // ═════════════════════════════════════════════════════════════════════════
  console.log("💉 Building prescriptions & dispenses...");
  const rxDosing: Record<string, { dose: string; freq: string; dur: string; qty: number; route: string }> = {
    "Paracetamol": { dose: "1 tablet", freq: "TDS", dur: "5 days", qty: 15, route: "Oral" },
    "Amoxicillin": { dose: "1 capsule", freq: "TDS", dur: "7 days", qty: 21, route: "Oral" },
    "Metronidazole": { dose: "1 tablet", freq: "TDS", dur: "5 days", qty: 15, route: "Oral" },
    "Ibuprofen": { dose: "1 tablet", freq: "BD", dur: "5 days", qty: 10, route: "Oral" },
    "Omeprazole": { dose: "1 capsule", freq: "OD", dur: "14 days", qty: 14, route: "Oral" },
    "Amlodipine": { dose: "1 tablet", freq: "OD", dur: "30 days", qty: 30, route: "Oral" },
    "Lisinopril": { dose: "1 tablet", freq: "OD", dur: "30 days", qty: 30, route: "Oral" },
    "Metformin": { dose: "1 tablet", freq: "BD", dur: "30 days", qty: 60, route: "Oral" },
    "Artemether/Lumefantrine": { dose: "4 tablets", freq: "BD", dur: "3 days", qty: 24, route: "Oral" },
    "Ciprofloxacin": { dose: "1 tablet", freq: "BD", dur: "7 days", qty: 14, route: "Oral" },
    "Normal Saline 0.9%": { dose: "1 bag", freq: "STAT", dur: "1 day", qty: 2, route: "IV" },
    "Diazepam": { dose: "1 ampoule", freq: "STAT", dur: "1 day", qty: 1, route: "IV" },
    "Folic Acid": { dose: "1 tablet", freq: "OD", dur: "30 days", qty: 30, route: "Oral" },
    "Ferrous Sulphate": { dose: "1 tablet", freq: "OD", dur: "30 days", qty: 30, route: "Oral" },
    "Vitamin B Complex": { dose: "10ml", freq: "BD", dur: "14 days", qty: 1, route: "Oral" },
  };
  const rxDrugs = drugItems.filter((d) => rxDosing[d.genericName]);

  const prescriptionEligible = encounters.filter((e) => Math.random() < 0.65);
  type PrescriptionSeed = { id: string; encounterId: string; patientId: string; doctorId: string; status: PrescriptionStatus; createdAt: Date };
  const prescriptions: PrescriptionSeed[] = [];
  type LineSeed = { id: string; prescriptionId: string; drugItemId: string; drugName: string; dose: string; frequency: string; duration: string; quantity: number; route: string; dispensedQty: number; status: PrescriptionStatus };
  const lines: LineSeed[] = [];

  for (const enc of prescriptionEligible) {
    const rxId = randomUUID();
    const drugsForRx = pickN(rxDrugs, randInt(1, 3));
    const overallStatus = enc.status === EncounterStatus.LOCKED ? pick([PrescriptionStatus.DISPENSED, PrescriptionStatus.DISPENSED, PrescriptionStatus.PARTIAL]) : PrescriptionStatus.PENDING;
    prescriptions.push({ id: rxId, encounterId: enc.id, patientId: enc.patientId, doctorId: enc.doctorId, status: overallStatus, createdAt: enc.createdAt });
    for (const drug of drugsForRx) {
      const dosing = rxDosing[drug.genericName];
      const lineStatus = overallStatus === PrescriptionStatus.DISPENSED ? PrescriptionStatus.DISPENSED : overallStatus === PrescriptionStatus.PARTIAL ? pick([PrescriptionStatus.DISPENSED, PrescriptionStatus.PENDING]) : PrescriptionStatus.PENDING;
      lines.push({
        id: randomUUID(), prescriptionId: rxId, drugItemId: drug.id, drugName: drug.genericName,
        dose: dosing.dose, frequency: dosing.freq, duration: dosing.dur, quantity: dosing.qty, route: dosing.route,
        dispensedQty: lineStatus === PrescriptionStatus.DISPENSED ? dosing.qty : 0, status: lineStatus,
      });
    }
  }
  await withRetry("prescriptions", () => prisma.prescription.createMany({ data: prescriptions }));
  await withRetry("prescriptionLines", () => prisma.prescriptionLine.createMany({ data: lines }));

  const dispenses = lines.filter((l) => l.status === PrescriptionStatus.DISPENSED).map((l) => ({
    id: randomUUID(), prescriptionLineId: l.id, dispensedById: pick(pharmacists).id, quantity: l.dispensedQty, dispensedAt: new Date(),
  }));
  await withRetry("dispenses", () => prisma.dispense.createMany({ data: dispenses }));
  console.log(`  ✅ ${prescriptions.length} prescriptions, ${lines.length} lines, ${dispenses.length} dispenses`);

  // ═════════════════════════════════════════════════════════════════════════
  // 10. INVESTIGATIONS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("🔬 Building investigations...");
  const labServiceCodes = ["LAB-FBC", "LAB-ESR", "LAB-UEC", "LAB-URI", "LAB-RBG", "LAB-MAL", "LAB-HIV", "LAB-WID"];
  const imgServiceCodes = ["IMG-CXR", "IMG-AUS"];
  const investigationEligible = encounters.filter((e) => Math.random() < 0.55);
  type InvestigationSeed = { id: string; encounterId: string; patientId: string; serviceId: string; orderedById: string; techId: string | null; status: InvestigationStatus; result: string | null; resultedAt: Date | null; createdAt: Date };
  const investigations: InvestigationSeed[] = [];
  for (const enc of investigationEligible) {
    const n = randInt(1, 2);
    const codes = pickN(Math.random() < 0.75 ? labServiceCodes : imgServiceCodes, n);
    for (const code of codes) {
      const isLab = code.startsWith("LAB");
      const completed = enc.status === EncounterStatus.LOCKED && Math.random() < 0.85;
      investigations.push({
        id: randomUUID(), encounterId: enc.id, patientId: enc.patientId, serviceId: svc(code).id,
        orderedById: enc.doctorId, techId: completed ? (isLab ? pick([...labTechs, ...labScientists]).id : pick(radiologists).id) : null,
        status: completed ? InvestigationStatus.COMPLETED : InvestigationStatus.PENDING,
        result: completed ? (code === "LAB-MAL" ? pick(["Positive - P. falciparum trophozoites seen", "Negative"]) : code === "LAB-FBC" ? "Hb 11.2 g/dL, WBC 7.8 x10^9/L, Platelets 230 x10^9/L - within normal limits" : "Within normal limits") : null,
        resultedAt: completed ? new Date(enc.createdAt.getTime() + 1000 * 60 * 60 * 3) : null,
        createdAt: enc.createdAt,
      });
    }
  }
  await withRetry("investigations", () => prisma.investigation.createMany({ data: investigations }));
  console.log(`  ✅ ${investigations.length} investigations`);

  // ═════════════════════════════════════════════════════════════════════════
  // 11. INVOICES + LINES + PAYMENTS + INSURANCE CLAIMS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("🧾 Building invoices, payments & claims...");
  const patientById: Record<string, PatientSeed> = {};
  patients.forEach((p) => (patientById[p.id] = p));

  const invoiceEligibleStatuses: EncounterStatus[] = [EncounterStatus.SUBMITTED, EncounterStatus.LOCKED];
  const invoiceEligible = encounters.filter((e) => invoiceEligibleStatuses.includes(e.status));
  type InvoiceSeed = { id: string; invoiceNo: string; patientId: string; encounterId: string; status: InvoiceStatus; totalAmount: number; paidAmount: number; discount: number; netAmount: number; balanceDue: number; paymentType: PaymentType; issuedAt: Date; paidAt: Date | null; createdAt: Date };
  const invoices: InvoiceSeed[] = [];
  type InvoiceLineSeed = { id: string; invoiceId: string; serviceId: string | null; drugItemId: string | null; description: string; quantity: number; unitPrice: number; totalPrice: number };
  const invoiceLines: InvoiceLineSeed[] = [];
  type PaymentSeed = { id: string; invoiceId: string; processedById: string; amount: number; method: PaymentMethod; receiptNo: string; paidAt: Date; createdAt: Date };
  const payments: PaymentSeed[] = [];
  type ClaimSeed = { id: string; invoiceId: string; insurerName: string; hmoCompanyId: string; claimAmount: number; amountReceived: number | null; status: InsuranceClaimStatus; submittedAt: Date | null };
  const claims: ClaimSeed[] = [];

  let invSeq = 0, recSeq = 0;
  for (const enc of invoiceEligible) {
    const patient = patientById[enc.patientId];
    const invId = randomUUID();
    const lineItems: InvoiceLineSeed[] = [];
    const consultCode = enc.type === EncounterType.EMERGENCY ? "CONS-EMR" : "CONS-NEW";
    const consultSvc = svc(consultCode);
    lineItems.push({ id: randomUUID(), invoiceId: invId, serviceId: consultSvc.id, drugItemId: null, description: consultSvc.name, quantity: 1, unitPrice: consultSvc.price, totalPrice: consultSvc.price });

    for (const inv of investigations.filter((i) => i.encounterId === enc.id)) {
      const s = services.find((s) => s.id === inv.serviceId)!;
      lineItems.push({ id: randomUUID(), invoiceId: invId, serviceId: s.id, drugItemId: null, description: s.name, quantity: 1, unitPrice: s.price, totalPrice: s.price });
    }
    for (const rx of prescriptions.filter((p) => p.encounterId === enc.id)) {
      for (const line of lines.filter((l) => l.prescriptionId === rx.id)) {
        const drug = drugItems.find((d) => d.id === line.drugItemId)!;
        const unitPrice = drug.sellingPrice;
        lineItems.push({ id: randomUUID(), invoiceId: invId, serviceId: null, drugItemId: drug.id, description: `${drug.genericName} ${drug.strength || ""}`.trim(), quantity: line.quantity, unitPrice, totalPrice: unitPrice * line.quantity });
      }
    }

    const totalAmount = lineItems.reduce((sum, l) => sum + l.totalPrice, 0);
    const isLocked = enc.status === EncounterStatus.LOCKED;
    let status: InvoiceStatus, paidAmount: number, balanceDue: number, paidAt: Date | null;
    const paymentRoll = Math.random();
    if (!isLocked) { status = InvoiceStatus.ISSUED; paidAmount = 0; balanceDue = totalAmount; paidAt = null; }
    else if (patient.paymentType === PaymentType.INSURANCE) { status = paymentRoll < 0.5 ? InvoiceStatus.PAID : InvoiceStatus.ISSUED; paidAmount = status === InvoiceStatus.PAID ? totalAmount : 0; balanceDue = totalAmount - paidAmount; paidAt = status === InvoiceStatus.PAID ? enc.createdAt : null; }
    else if (paymentRoll < 0.7) { status = InvoiceStatus.PAID; paidAmount = totalAmount; balanceDue = 0; paidAt = enc.createdAt; }
    else if (paymentRoll < 0.85) { status = InvoiceStatus.PARTIAL; paidAmount = Math.round(totalAmount * 0.5); balanceDue = totalAmount - paidAmount; paidAt = null; }
    else { status = InvoiceStatus.ISSUED; paidAmount = 0; balanceDue = totalAmount; paidAt = null; }

    invSeq++;
    invoices.push({ id: invId, invoiceNo: `INV-${YEAR}-${pad(invSeq)}`, patientId: enc.patientId, encounterId: enc.id, status, totalAmount, paidAmount, discount: 0, netAmount: totalAmount, balanceDue, paymentType: patient.paymentType, issuedAt: enc.createdAt, paidAt, createdAt: enc.createdAt });
    invoiceLines.push(...lineItems);

    if (paidAmount > 0) {
      recSeq++;
      payments.push({ id: randomUUID(), invoiceId: invId, processedById: pick(cashiers).id, amount: paidAmount, method: pick([PaymentMethod.CASH, PaymentMethod.BANK_TRANSFER, PaymentMethod.POS]), receiptNo: `REC-${YEAR}-${pad(recSeq)}`, paidAt: enc.createdAt, createdAt: enc.createdAt });
    }
    if (patient.paymentType === PaymentType.INSURANCE) {
      const hmo = hmoCompanies.find((h) => h.id === patient.hmoCompanyId)!;
      claims.push({ id: randomUUID(), invoiceId: invId, insurerName: hmo.name, hmoCompanyId: hmo.id, claimAmount: totalAmount, amountReceived: status === InvoiceStatus.PAID ? totalAmount : null, status: status === InvoiceStatus.PAID ? InsuranceClaimStatus.PAID : pick([InsuranceClaimStatus.DRAFT, InsuranceClaimStatus.SUBMITTED, InsuranceClaimStatus.APPROVED]), submittedAt: status === InvoiceStatus.PAID ? enc.createdAt : null });
    }
  }
  await withRetry("invoices", () => prisma.invoice.createMany({ data: invoices }));
  await withRetry("invoiceLines", () => prisma.invoiceLine.createMany({ data: invoiceLines }));
  await withRetry("payments", () => prisma.payment.createMany({ data: payments }));
  await withRetry("insuranceClaims", () => prisma.insuranceClaim.createMany({ data: claims }));
  console.log(`  ✅ ${invoices.length} invoices, ${invoiceLines.length} lines, ${payments.length} payments, ${claims.length} insurance claims`);

  // ═════════════════════════════════════════════════════════════════════════
  // 12. ADMISSIONS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("🏨 Building admissions...");
  const inpatientEncounters = encounters.filter((e) => e.type === EncounterType.INPATIENT);
  type AdmissionSeed = { id: string; patientId: string; encounterId: string; wardId: string; bedId: string; admittedById: string; status: AdmissionStatus; admissionDate: Date; dischargeDate: Date | null; admissionDiagnosis: string; };
  const admissions: AdmissionSeed[] = [];
  const occupiedBedIds: string[] = [];
  const availableBeds = [...beds];

  for (const enc of inpatientEncounters.slice(0, Math.min(8, inpatientEncounters.length))) {
    if (!availableBeds.length) break;
    const bed = availableBeds.splice(randInt(0, availableBeds.length - 1), 1)[0];
    const isActive = Math.random() < 0.5;
    const c = pick(complaints);
    admissions.push({
      id: randomUUID(), patientId: enc.patientId, encounterId: enc.id, wardId: bed.wardId, bedId: bed.id,
      admittedById: pick(nurses).id, status: isActive ? AdmissionStatus.ACTIVE : AdmissionStatus.DISCHARGED,
      admissionDate: enc.createdAt, dischargeDate: isActive ? null : new Date(enc.createdAt.getTime() + 1000 * 60 * 60 * 24 * randInt(2, 6)),
      admissionDiagnosis: c.diag,
    });
    if (isActive) occupiedBedIds.push(bed.id);
  }
  await withRetry("admissions", () => prisma.admission.createMany({ data: admissions }));
  if (occupiedBedIds.length) {
    await withRetry("bedStatus", () => prisma.bed.updateMany({ where: { id: { in: occupiedBedIds } }, data: { status: BedStatus.OCCUPIED } }));
  }
  console.log(`  ✅ ${admissions.length} admissions (${occupiedBedIds.length} beds now occupied)`);

  // ═════════════════════════════════════════════════════════════════════════
  // 13. APPOINTMENTS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("📅 Building appointments...");
  const apptReasons = ["Follow-up review", "Antenatal clinic visit", "Post-operative review", "Chronic disease management review", "Specialist referral consultation", "Routine check-up"];
  const appointmentPatients = pickN(patients, 18);
  const appointments = appointmentPatients.map((p) => ({
    id: randomUUID(), patientId: p.id, doctorId: pick(doctors).id, date: daysFromNow(randInt(1, 30)),
    status: pick([AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED]), reason: pick(apptReasons),
  }));
  await withRetry("appointments", () => prisma.appointment.createMany({ data: appointments }));
  console.log(`  ✅ ${appointments.length} appointments`);

  // ═════════════════════════════════════════════════════════════════════════
  // 14. ANC BOOKINGS
  // ═════════════════════════════════════════════════════════════════════════
  console.log("🤰 Building ANC bookings...");
  const femaleAdults = patients.filter((p) => p.gender === Gender.FEMALE && (YEAR - p.dob.getFullYear()) >= 16 && (YEAR - p.dob.getFullYear()) <= 42);
  const ancPatients = pickN(femaleAdults, Math.min(8, femaleAdults.length));
  const ancBookings = ancPatients.map((p, idx) => {
    const lmp = daysAgo(randInt(30, 250));
    const edd = new Date(lmp.getTime() + 1000 * 60 * 60 * 24 * 280);
    return {
      id: randomUUID(), patientId: p.id, ancNumber: `ANC/${YEAR}/${pad(idx + 1, 4)}`,
      consultant: `Dr. ${pick(doctors).lastName}`, gravida: randInt(1, 5), para: randInt(0, 4), miscarriages: randInt(0, 1), livingChildren: randInt(0, 4),
      lmp, edd, egaAtBooking: `${randInt(8, 32)} weeks`, status: "ACTIVE", bookingOfficerId: pick(nurses).id,
    };
  });
  await withRetry("ancBookings", () => prisma.ancBooking.createMany({ data: ancBookings }));
  console.log(`  ✅ ${ancBookings.length} ANC bookings`);

  // ═════════════════════════════════════════════════════════════════════════
  console.log("\n🎉 Fake sample data seeding complete!\n");
  console.log("Login credentials (all staff share the same password unless noted):");
  console.log("  ADMIN:       admin@emr.hospital / Admin@1234");
  console.log("  PROPRIETOR:  proprietor@emr.hospital / Owner@1234");
  console.log("  All others:  <see users table> / Password@123");
  console.log(`  e.g. DOCTOR: ${doctors[0].email} / Password@123`);
  console.log(`  e.g. NURSE:  ${nurses[0].email} / Password@123`);
  console.log(`  e.g. PHARMACIST: ${pharmacists[0].email} / Password@123`);
  console.log(`  e.g. CASHIER: ${cashiers[0].email} / Password@123`);
  console.log(`  e.g. RECEPTIONIST: ${receptionists[0].email} / Password@123`);
}

main()
  .catch((e) => {
    console.error("❌ Seeding error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
