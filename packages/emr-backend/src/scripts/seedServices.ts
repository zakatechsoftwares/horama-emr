/**
 * Service Price List Seed Script
 * Reads an Excel file (List of Services.xlsx or specified path) and populates the Service tariff database.
 *
 * Usage:
 *   npx ts-node src/scripts/seedServices.ts [optional_path_to_excel]
 */

import * as XLSX from "xlsx";
import * as path from "path";
import * as fs from "fs";
import { PrismaClient } from "@prisma/client";
import * as dotenv from "dotenv";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

let dbUrl = process.env.DATABASE_URL || "";
if (dbUrl && !dbUrl.includes("sslmode=")) {
  dbUrl += dbUrl.includes("?") ? "&sslmode=no-verify" : "?sslmode=no-verify";
}

const prisma = new PrismaClient({
  datasources: dbUrl ? { db: { url: dbUrl } } : undefined,
});

const VALID_CATEGORIES = [
  "CONSULTATION",
  "PROCEDURE",
  "SURGICAL_PROCEDURE",
  "LABOUR",
  "ULTRASOUND",
  "AMENITY_WARD",
  "ANC",
  "INVESTIGATION",
  "LABORATORY",
  "RADIOLOGY",
  "NURSING",
  "WARD",
  "OTHER",
] as const;

type ServiceCategory = typeof VALID_CATEGORIES[number];

function normalizeCategory(raw: string | undefined): ServiceCategory {
  if (!raw) return "OTHER";
  const up = raw.toString().trim().toUpperCase();
  
  if (up.includes("CONSULT")) return "CONSULTATION";
  if (up.includes("LABOUR") || up.includes("LABOR")) return "LABOUR";
  if (up.includes("ULTRASOUND") || up.includes("USS") || up.includes("SONO")) return "ULTRASOUND";
  if (up.includes("AMENITY")) return "AMENITY_WARD";
  if (up === "ANC" || up.includes("ANTENATAL")) return "ANC";
  if (up.includes("LAB") || up.includes("HAEMAT") || up.includes("BIOCHEM") || up.includes("MICRO")) return "LABORATORY";
  if (up.includes("RAD") || up.includes("X-RAY") || up.includes("SCAN")) return "RADIOLOGY";
  if (up.includes("INVEST")) return "INVESTIGATION";
  if (up.includes("SURGICAL") || up.includes("SURGERY") || up.includes("THEATRE")) return "SURGICAL_PROCEDURE";
  if (up.includes("PROCED")) return "PROCEDURE";
  if (up.includes("NURS")) return "NURSING";
  if (up.includes("WARD") || up.includes("BED")) return "WARD";

  return VALID_CATEGORIES.includes(up as ServiceCategory) ? (up as ServiceCategory) : "OTHER";
}

function toNum(val: any): number | null {
  if (val === undefined || val === null || val === "") return null;
  const n = parseFloat(String(val).replace(/[^0-9.]/g, ""));
  return isNaN(n) ? null : n;
}

function col(row: any, ...names: string[]): string {
  const wanted = new Set(names.map((n) => n.trim().toLowerCase()));
  for (const key of Object.keys(row)) {
    if (!wanted.has(key.trim().toLowerCase())) continue;
    if (row[key] !== undefined && row[key] !== "") return String(row[key]).trim();
  }
  return "";
}

async function main() {
  const customPath = process.argv[2];
  const defaultPath = "C:/Users/Saka Shittu Adeyemi/Desktop/emr/List of Services.xlsx";
  const xlsxPath = path.resolve(customPath || defaultPath);

  if (!fs.existsSync(xlsxPath)) {
    console.error(`❌ File not found: ${xlsxPath}`);
    console.log(`💡 Usage: npx ts-node src/scripts/seedServices.ts "C:/path/to/your/services.xlsx"`);
    process.exit(1);
  }

  console.log(`📂 Reading: ${xlsxPath}`);
  const workbook = XLSX.readFile(xlsxPath);
  const sheetName = workbook.SheetNames[0];
  console.log(`📋 Using sheet: "${sheetName}"`);

  const sheet = workbook.Sheets[sheetName];
  const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

  if (rows.length === 0) {
    console.error("❌ No rows found in the sheet.");
    process.exit(1);
  }

  console.log("\n🔍 Detected columns:", Object.keys(rows[0]));
  console.log(`📊 Total rows: ${rows.length}\n`);

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;

    const name = col(row, "name", "Name", "NAME", "Service Name", "SERVICE NAME", "Description", "DESCRIPTION");
    if (!name) {
      console.warn(`  ⚠️  Row ${rowNum}: No service name — skipped`);
      skipped++;
      continue;
    }

    const code = col(row, "code", "Code", "CODE", "Service Code", "SERVICE CODE") || null;
    const catRaw = col(row, "category", "Category", "CATEGORY", "Type", "TYPE");
    const priceRaw = col(row, "price", "Price", "PRICE", "Amount", "AMOUNT", "Tariff", "TARIFF", "Cost", "COST");
    const description = col(row, "description", "Description", "DESCRIPTION", "Notes", "NOTES") || null;

    const price = toNum(priceRaw) ?? 0;
    const category = normalizeCategory(catRaw);

    try {
      await prisma.service.upsert({
        where: { name },
        update: {
          code: code || undefined,
          category: category as any,
          price,
          description: description || undefined,
          isActive: true,
        },
        create: {
          name,
          code: code || undefined,
          category: category as any,
          price,
          description: description || undefined,
          isActive: true,
        },
      });
      created++;
      if (created % 25 === 0) console.log(`  ✅ ${created} services processed...`);
    } catch (err: any) {
      console.error(`  ❌ Row ${rowNum} (${name}): ${err.message}`);
      skipped++;
    }
  }

  console.log(`\n🎉 Done! ${created} services processed (${updated} updated). ${skipped} rows skipped.`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("Fatal error:", e);
  await prisma.$disconnect();
  process.exit(1);
});
