/**
 * Drug Formulary Seed Script
 * Reads List of DrugsSaddam.xlsx, clears existing drugs, and uploads all drugs.
 *
 * Run from the emr root folder:
 *   npx ts-node -e "require('./packages/emr-backend/src/scripts/seedDrugs.ts')"
 *
 * OR from packages/emr-backend:
 *   npx ts-node src/scripts/seedDrugs.ts
 */

import * as XLSX from "xlsx";
import * as path from "path";
import * as fs from "fs";
import { PrismaClient } from "@prisma/client";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

let dbUrl = process.env.DATABASE_URL || "";
if (dbUrl) {
  dbUrl += dbUrl.includes("?") ? "&" : "?";
  dbUrl += "sslmode=no-verify&connect_timeout=30&pool_timeout=30";
}

const prisma = new PrismaClient({
  datasources: dbUrl ? { db: { url: dbUrl } } : undefined,
});

// ─── Helpers ────────────────────────────────────────────────────────────────

const VALID_FORMS = [
  "TABLET","CAPSULE","SYRUP","SUSPENSION","INJECTION",
  "CREAM","OINTMENT","DROPS","INHALER","SUPPOSITORY",
  "PATCH","CONSUMABLE","OTHER",
] as const;

type DrugForm = typeof VALID_FORMS[number];

function normalizeForm(raw: string | undefined): DrugForm {
  if (!raw) return "OTHER";
  const up = raw.toString().trim().toUpperCase();
  return VALID_FORMS.includes(up as DrugForm) ? (up as DrugForm) : "OTHER";
}

function toNum(val: any): number | null {
  if (val === undefined || val === null || val === "") return null;
  const n = parseFloat(String(val).replace(/[^0-9.]/g, ""));
  return isNaN(n) ? null : n;
}

function col(row: any, ...names: string[]): string {
  for (const n of names) {
    if (row[n] !== undefined && row[n] !== "") return String(row[n]).trim();
  }
  return "";
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const xlsxPath = path.resolve("C:/Users/Saka Shittu Adeyemi/Desktop/emr/List of DrugsSaddam.xlsx");

  if (!fs.existsSync(xlsxPath)) {
    console.error(`❌ File not found: ${xlsxPath}`);
    process.exit(1);
  }

  console.log(`📂 Reading: ${xlsxPath}`);
  const maskedUrl = dbUrl.replace(/:([^:@]+)@/, ":****@");
  console.log(`🔌 Database URL: ${maskedUrl}`);
  const workbook = XLSX.readFile(xlsxPath);
  const sheetName = workbook.SheetNames[0];
  console.log(`📋 Using sheet: "${sheetName}"`);

  const sheet = workbook.Sheets[sheetName];
  const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

  if (rows.length === 0) {
    console.error("❌ No rows found in the sheet.");
    process.exit(1);
  }

  // Print columns so we can verify mapping
  console.log("\n🔍 Detected columns:", Object.keys(rows[0]));
  console.log(`📊 Total rows: ${rows.length}\n`);

  // ── Step 1: Delete in dependency order ────────────────────────────────────
  console.log("🗑️  Clearing existing drug data...");
  await prisma.stockAlert.deleteMany();
  await prisma.stockReceipt.deleteMany();
  await prisma.stockTransfer.deleteMany();
  await prisma.shopStock.deleteMany();
  await prisma.storeStock.deleteMany();
  await prisma.supplierPurchaseOrderLine.deleteMany();
  await prisma.prescriptionLine.deleteMany();
  await prisma.invoiceLine.deleteMany();
  await prisma.drugItem.deleteMany();
  console.log("✅ All existing drugs cleared.\n");

  // ── Step 2: Insert from Excel ──────────────────────────────────────────────
  let created = 0;
  let skipped = 0;
  let duplicates = 0;
  const seenKeys = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2; // +2 because row 1 is the header

    const brandNameRaw = col(row, "brandName", "Brand Name", "BRAND NAME", "brand_name", "Brand");

    let genericName = col(row,
      "genericName", "Generic Name", "GENERIC NAME", "generic_name",
      "Drug Name", "DRUG NAME", "drug name", "Name", "NAME", "drug",
    );

    if (!genericName && brandNameRaw) genericName = brandNameRaw;

    if (!genericName) {
      // Fully blank spacer row — skip silently, don't count as a warning.
      const hasAnyData = Object.values(row).some((v) => String(v).trim() !== "");
      if (hasAnyData) {
        console.warn(`  ⚠️  Row ${rowNum}: No generic name — skipped`);
        skipped++;
      }
      continue;
    }

    const brandName = brandNameRaw || null;
    const formRaw     = col(row, "form", "Form", "FORM", "Drug Form", "DRUG FORM", "dosage form", "Dosage Form");
    const strength    = col(row, "strength", "Strength", "STRENGTH", "Dose", "DOSE") || null;
    // "Dispensing Unit" columns feed baseUnit (the small, patient-facing unit) and
    // "Base Unit" columns feed unit (the bulk/purchasing unit) — matching the swapped
    // roles used everywhere else (see pharmacyController.ts POST /drugs).
    const baseUnit    = col(row, "unit", "Unit", "UNIT", "Dispensing Unit", "DISPENSING UNIT") || "tablet";
    const unit        = col(row, "baseUnit", "Base Unit", "BASE UNIT", "base_unit") || null;
    const category    = col(row, "category", "Category", "CATEGORY") || null;

    const sellingPrice     = toNum(col(row, "sellingPrice", "Selling Price", "SELLING PRICE", "Price", "PRICE", "selling_price", "cost", "Cost"));
    const minimumStock     = toNum(col(row, "minimumStock", "Minimum Stock", "MINIMUM STOCK", "Min Stock", "MIN STOCK", "minimum_stock")) ?? 10;
    const conversionFactor = toNum(col(row, "conversionFactor", "Conversion Factor", "CONVERSION FACTOR", "conversion_factor"));

    const dedupeKey = [genericName, brandName, formRaw, strength, unit].join("|").toLowerCase();
    if (seenKeys.has(dedupeKey)) {
      duplicates++;
      continue;
    }
    seenKeys.add(dedupeKey);

    try {
      await prisma.drugItem.create({
        data: {
          genericName,
          brandName: brandName || undefined,
          form: normalizeForm(formRaw),
          strength: strength || undefined,
          unit: unit || baseUnit,
          baseUnit: baseUnit || undefined,
          conversionFactor: conversionFactor || undefined,
          minimumStock: Math.round(minimumStock),
          sellingPrice: sellingPrice ?? undefined,
          category: category || undefined,
          isActive: true,
        },
      });
      created++;
      if (created % 25 === 0) console.log(`  ✅ ${created} drugs inserted...`);
    } catch (err: any) {
      console.error(`  ❌ Row ${rowNum} (${genericName}): ${err.message}`);
      skipped++;
    }
  }

  console.log(`\n🎉 Done! ${created} drugs inserted. ${skipped} rows skipped. ${duplicates} duplicate rows merged.`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("Fatal error:", e);
  await prisma.$disconnect();
  process.exit(1);
});
