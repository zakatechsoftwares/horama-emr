const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const LAB_TEMPLATES = {
  "Full Blood Count (FBC)": [
    { key: "wbc", label: "White Blood Cells (WBC)", unit: "× 10⁹/L", refRange: "4.0 – 11.0" },
    { key: "rbc", label: "Red Blood Cells (RBC)", unit: "× 10¹²/L", refRange: "4.2 – 5.4" },
    { key: "hb", label: "Hemoglobin (Hb)", unit: "g/dL", refRange: "12.0 – 16.0" },
    { key: "pcv", label: "Packed Cell Volume (PCV)", unit: "%", refRange: "37 – 47" },
    { key: "mcv", label: "Mean Corpuscular Volume (MCV)", unit: "fL", refRange: "80 – 100" },
    { key: "mch", label: "Mean Corpuscular Hemoglobin (MCH)", unit: "pg", refRange: "27 – 33" },
    { key: "plt", label: "Platelets", unit: "× 10⁹/L", refRange: "150 – 400" },
  ],
  "Basic Metabolic Panel (BMP)": [
    { key: "sodium", label: "Sodium (Na+)", unit: "mmol/L", refRange: "135 – 145" },
    { key: "potassium", label: "Potassium (K+)", unit: "mmol/L", refRange: "3.5 – 5.0" },
    { key: "chloride", label: "Chloride (Cl-)", unit: "mmol/L", refRange: "98 – 106" },
    { key: "bicarb", label: "Bicarbonate (HCO3-)", unit: "mmol/L", refRange: "22 – 28" },
    { key: "bun", label: "Blood Urea Nitrogen (BUN)", unit: "mg/dL", refRange: "7 – 20" },
    { key: "creatinine", label: "Creatinine", unit: "mg/dL", refRange: "0.6 – 1.2" },
    { key: "glucose", label: "Glucose", unit: "mg/dL", refRange: "70 – 100" },
  ],
  "Liver Function Test (LFT)": [
    { key: "alt", label: "ALT (SGPT)", unit: "U/L", refRange: "7 – 56" },
    { key: "ast", label: "AST (SGOT)", unit: "U/L", refRange: "10 – 40" },
    { key: "alp", label: "Alkaline Phosphatase (ALP)", unit: "U/L", refRange: "44 – 147" },
    { key: "bil_total", label: "Total Bilirubin", unit: "mg/dL", refRange: "0.1 – 1.2" },
    { key: "bil_direct", label: "Direct Bilirubin", unit: "mg/dL", refRange: "0.0 – 0.3" },
    { key: "albumin", label: "Albumin", unit: "g/dL", refRange: "3.4 – 5.4" },
    { key: "total_protein", label: "Total Protein", unit: "g/dL", refRange: "6.0 – 8.3" },
  ],
  "Urinalysis": [
    { key: "color", label: "Color", unit: "", refRange: "Pale Yellow" },
    { key: "appearance", label: "Appearance", unit: "", refRange: "Clear" },
    { key: "ph", label: "pH", unit: "", refRange: "4.5 – 8.0" },
    { key: "sg", label: "Specific Gravity", unit: "", refRange: "1.005 – 1.030" },
    { key: "protein", label: "Protein", unit: "", refRange: "Negative" },
    { key: "glucose_urine", label: "Glucose", unit: "", refRange: "Negative" },
    { key: "ketones", label: "Ketones", unit: "", refRange: "Negative" },
    { key: "blood", label: "Blood", unit: "", refRange: "Negative" },
    { key: "leukocytes", label: "Leukocytes", unit: "", refRange: "Negative" },
    { key: "nitrites", label: "Nitrites", unit: "", refRange: "Negative" },
  ],
  "Malaria Parasite (MP)": [
    { key: "mp", label: "Malaria Parasite", unit: "", refRange: "Negative" },
  ]
};

async function main() {
  const allParams = Object.values(LAB_TEMPLATES).flat();
  for (const p of allParams) {
    try {
      await prisma.labParameter.upsert({
        where: { name: p.label },
        update: {},
        create: {
          name: p.label,
          unit: p.unit || null,
          refRange: p.refRange || null
        }
      });
      console.log("Upserted:", p.label);
    } catch (e) {
      console.error("Failed to upsert:", p.label, e.message);
    }
  }
}
main().then(() => prisma.$disconnect());
