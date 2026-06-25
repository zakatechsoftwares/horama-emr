"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const prisma = new client_1.PrismaClient();
async function main() {
    console.log("🌱 Seeding EMR database...");
    // ── Admin user ──────────────────────────────────────────────────────────────
    const adminExists = await prisma.user.findFirst({ where: { role: "ADMIN" } });
    if (!adminExists) {
        await prisma.user.create({
            data: {
                staffId: "ADM-001",
                email: "admin@emr.hospital",
                passwordHash: await bcryptjs_1.default.hash("Admin@1234", 12),
                name: "System Administrator",
                role: client_1.UserRole.ADMIN,
                phone: null,
            },
        });
        console.log("✅ Admin user created: admin@emr.hospital / Admin@1234");
    }
    // ── Proprietor ──────────────────────────────────────────────────────────────
    const propExists = await prisma.user.findFirst({ where: { role: "PROPRIETOR" } });
    if (!propExists) {
        await prisma.user.create({
            data: {
                staffId: "OWN-001",
                email: "proprietor@emr.hospital",
                passwordHash: await bcryptjs_1.default.hash("Owner@1234", 12),
                name: "Hospital Proprietor",
                role: client_1.UserRole.PROPRIETOR,
            },
        });
        console.log("✅ Proprietor created: proprietor@emr.hospital / Owner@1234");
    }
    // ── Core Services (Consultation + Procedures) ───────────────────────────────
    const services = [
        { name: "New Patient Consultation", code: "CONS-NEW", category: client_1.ServiceCategory.CONSULTATION, price: 5000 },
        { name: "Follow-up Consultation", code: "CONS-FUP", category: client_1.ServiceCategory.CONSULTATION, price: 3000 },
        { name: "Emergency Consultation", code: "CONS-EMR", category: client_1.ServiceCategory.CONSULTATION, price: 8000 },
        { name: "Full Blood Count (FBC)", code: "LAB-FBC", category: client_1.ServiceCategory.INVESTIGATION, price: 3500 },
        { name: "ESR / CRP", code: "LAB-ESR", category: client_1.ServiceCategory.INVESTIGATION, price: 2500 },
        { name: "Urea, Electrolytes & Creatinine", code: "LAB-UEC", category: client_1.ServiceCategory.INVESTIGATION, price: 6000 },
        { name: "Liver Function Tests", code: "LAB-LFT", category: client_1.ServiceCategory.INVESTIGATION, price: 6500 },
        { name: "Urinalysis", code: "LAB-URI", category: client_1.ServiceCategory.INVESTIGATION, price: 1500 },
        { name: "Random Blood Glucose", code: "LAB-RBG", category: client_1.ServiceCategory.INVESTIGATION, price: 1000 },
        { name: "Fasting Blood Glucose", code: "LAB-FBG", category: client_1.ServiceCategory.INVESTIGATION, price: 1000 },
        { name: "Blood Culture", code: "LAB-BCU", category: client_1.ServiceCategory.INVESTIGATION, price: 8000 },
        { name: "Malaria Rapid Test", code: "LAB-MAL", category: client_1.ServiceCategory.INVESTIGATION, price: 1500 },
        { name: "HIV Test", code: "LAB-HIV", category: client_1.ServiceCategory.INVESTIGATION, price: 2000 },
        { name: "Coagulation Profile", code: "LAB-COA", category: client_1.ServiceCategory.INVESTIGATION, price: 5000 },
        { name: "Troponin", code: "LAB-TRO", category: client_1.ServiceCategory.INVESTIGATION, price: 7500 },
        { name: "Chest X-Ray", code: "IMG-CXR", category: client_1.ServiceCategory.INVESTIGATION, price: 5000 },
        { name: "Abdominal Ultrasound", code: "IMG-AUS", category: client_1.ServiceCategory.INVESTIGATION, price: 10000 },
        { name: "CT Scan", code: "IMG-CT", category: client_1.ServiceCategory.INVESTIGATION, price: 60000 },
        { name: "MRI", code: "IMG-MRI", category: client_1.ServiceCategory.INVESTIGATION, price: 80000 },
        { name: "Echocardiography", code: "IMG-ECG", category: client_1.ServiceCategory.INVESTIGATION, price: 25000 },
        { name: "ECG", code: "PROC-ECG", category: client_1.ServiceCategory.PROCEDURE, price: 3500 },
        { name: "IV Line Insertion", code: "PROC-IVL", category: client_1.ServiceCategory.PROCEDURE, price: 2000 },
        { name: "Wound Dressing", code: "PROC-WD", category: client_1.ServiceCategory.PROCEDURE, price: 1500 },
        { name: "Suturing", code: "PROC-SUT", category: client_1.ServiceCategory.PROCEDURE, price: 5000 },
        { name: "Ward Admission (per day)", code: "WARD-GEN", category: client_1.ServiceCategory.WARD, price: 8000 },
        { name: "ICU Bed (per day)", code: "WARD-ICU", category: client_1.ServiceCategory.WARD, price: 25000 },
        { name: "Nursing Care", code: "NURS-GEN", category: client_1.ServiceCategory.NURSING, price: 2000 },
    ];
    for (const svc of services) {
        await prisma.service.upsert({
            where: { code: svc.code },
            update: { price: svc.price },
            create: { ...svc, price: svc.price },
        });
    }
    console.log(`✅ ${services.length} services seeded`);
    // ── Common Drugs ─────────────────────────────────────────────────────────────
    const drugs = [
        { genericName: "Paracetamol", form: client_1.DrugForm.TABLET, strength: "500mg", unit: "tablet", minimumStock: 500 },
        { genericName: "Amoxicillin", form: client_1.DrugForm.CAPSULE, strength: "500mg", unit: "capsule", minimumStock: 200 },
        { genericName: "Metronidazole", form: client_1.DrugForm.TABLET, strength: "400mg", unit: "tablet", minimumStock: 200 },
        { genericName: "Ibuprofen", form: client_1.DrugForm.TABLET, strength: "400mg", unit: "tablet", minimumStock: 300 },
        { genericName: "Omeprazole", form: client_1.DrugForm.CAPSULE, strength: "20mg", unit: "capsule", minimumStock: 150 },
        { genericName: "Amlodipine", form: client_1.DrugForm.TABLET, strength: "5mg", unit: "tablet", minimumStock: 100 },
        { genericName: "Lisinopril", form: client_1.DrugForm.TABLET, strength: "10mg", unit: "tablet", minimumStock: 100 },
        { genericName: "Metformin", form: client_1.DrugForm.TABLET, strength: "500mg", unit: "tablet", minimumStock: 200 },
        { genericName: "Artemether/Lumefantrine", brandName: "Coartem", form: client_1.DrugForm.TABLET, strength: "20/120mg", unit: "tablet", minimumStock: 100 },
        { genericName: "Ciprofloxacin", form: client_1.DrugForm.TABLET, strength: "500mg", unit: "tablet", minimumStock: 150 },
        { genericName: "Normal Saline 0.9%", form: client_1.DrugForm.INJECTION, strength: "1000ml", unit: "bag", minimumStock: 50 },
        { genericName: "Ringer's Lactate", form: client_1.DrugForm.INJECTION, strength: "1000ml", unit: "bag", minimumStock: 50 },
        { genericName: "Diazepam", form: client_1.DrugForm.INJECTION, strength: "10mg/2ml", unit: "ampoule", minimumStock: 30 },
        { genericName: "Morphine", form: client_1.DrugForm.INJECTION, strength: "10mg/ml", unit: "ampoule", minimumStock: 20 },
        { genericName: "Oxytocin", form: client_1.DrugForm.INJECTION, strength: "10IU/ml", unit: "ampoule", minimumStock: 30 },
    ];
    for (const drug of drugs) {
        const existing = await prisma.drugItem.findFirst({
            where: { genericName: drug.genericName, strength: drug.strength },
        });
        if (!existing) {
            const created = await prisma.drugItem.create({ data: drug });
            // Init store and shop stock at 0
            await prisma.storeStock.create({ data: { drugItemId: created.id, quantity: 0 } });
            await prisma.shopStock.create({ data: { drugItemId: created.id, quantity: 0 } });
        }
    }
    console.log(`✅ ${drugs.length} drugs seeded`);
    // ── Wards & Beds ─────────────────────────────────────────────────────────────
    const wards = [
        { name: "General Ward", beds: ["A1", "A2", "A3", "A4", "A5", "A6"] },
        { name: "Female Ward", beds: ["B1", "B2", "B3", "B4"] },
        { name: "Maternity Ward", beds: ["C1", "C2", "C3", "C4"] },
        { name: "Paediatric Ward", beds: ["D1", "D2", "D3", "D4"] },
        { name: "ICU", beds: ["ICU-1", "ICU-2", "ICU-3"] },
    ];
    for (const ward of wards) {
        const w = await prisma.ward.upsert({
            where: { name: ward.name },
            update: {},
            create: { name: ward.name },
        });
        for (const bedNo of ward.beds) {
            const exists = await prisma.bed.findFirst({ where: { wardId: w.id, bedNo } });
            if (!exists) {
                await prisma.bed.create({ data: { wardId: w.id, bedNo } });
            }
        }
    }
    console.log(`✅ ${wards.length} wards and beds seeded`);
    console.log("\n🎉 Database seeding complete!");
}
main()
    .catch((e) => {
    console.error("❌ Seeding error:", e);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
});
//# sourceMappingURL=seed.js.map