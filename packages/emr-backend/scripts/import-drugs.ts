import * as xlsx from "xlsx";
import { PrismaClient, DrugForm } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_FILE_PATH =
  "I:/My Drive/Horama Specilaist Hospital EMR/Data of service and drugs/List of DrugsSaddam (3).xlsx";
const DEFAULT_SHEET_NAME = "EMR_Import";

const VALID_FORMS = new Set(Object.values(DrugForm) as string[]);

// Maps normalized source-sheet form text -> DrugForm enum value.
const FORM_ALIASES: Record<string, string> = {
  "IV FLUID": "IV_FLUID",
  SACHET: "SACHET",
};

function normalizeHeader(h: any): string {
  return String(h ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

// Maps a normalized header string to the internal field name we use below.
const HEADER_MAP: Record<string, string> = {
  "sku no.": "sku",
  "sku no": "sku",
  sku: "sku",
  genericname: "genericName",
  "generic name": "genericName",
  brandname: "brandName",
  "brand name": "brandName",
  manufacturer: "manufacturer",
  form: "form",
  strengthvalue: "strengthValue",
  "strength value": "strengthValue",
  strengthunit: "strengthUnit",
  "strength unit": "strengthUnit",
  "dispensing unit": "unit",
  "quantity/dispensing unit": "conversionFactor",
  "unit of quantity/dispensing unit": "baseUnit",
  minimumstock: "minimumStock",
  "minimum stock": "minimumStock",
  sellingprice: "sellingPrice",
  "selling price": "sellingPrice",
  category: "category",
};

function normalizeForm(raw: any): { form: string; wasUnknown: boolean } {
  const cleaned = String(raw ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  if (FORM_ALIASES[cleaned]) return { form: FORM_ALIASES[cleaned], wasUnknown: false };
  const asEnum = cleaned.replace(/ /g, "_");
  if (VALID_FORMS.has(asEnum)) return { form: asEnum, wasUnknown: false };
  return { form: "OTHER", wasUnknown: true };
}

function toNumberOrNull(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function trimOrNull(v: any): string | null {
  const s = String(v ?? "").trim();
  return s ? s : null;
}

async function main() {
  const filePath = process.argv[2] || DEFAULT_FILE_PATH;
  const wipe = !process.argv.includes("--no-wipe");

  console.log(`Loading: ${filePath}`);
  const workbook = xlsx.readFile(filePath);
  const sheetName = workbook.SheetNames.includes(DEFAULT_SHEET_NAME)
    ? DEFAULT_SHEET_NAME
    : workbook.SheetNames[0];
  console.log(`Using sheet: ${sheetName}`);
  const sheet = workbook.Sheets[sheetName];
  const rows = xlsx.utils.sheet_to_json<any[]>(sheet, { header: 1 });

  if (rows.length < 2) {
    console.error("No data rows found.");
    process.exit(1);
  }

  const headerRow = rows[0];
  const colIndex: Record<string, number> = {};
  headerRow.forEach((h, i) => {
    const field = HEADER_MAP[normalizeHeader(h)];
    if (field) colIndex[field] = i;
  });

  const required = ["genericName", "form", "unit"];
  const missingRequired = required.filter((f) => colIndex[f] === undefined);
  if (missingRequired.length) {
    console.error(`Missing required column(s) in header row: ${missingRequired.join(", ")}`);
    console.error("Header row was:", JSON.stringify(headerRow));
    process.exit(1);
  }

  const get = (row: any[], field: string) =>
    colIndex[field] !== undefined ? row[colIndex[field]] : undefined;

  type ParsedDrug = {
    sku: string | null;
    genericName: string;
    brandName: string | null;
    manufacturer: string | null;
    form: string;
    strength: string | null;
    unit: string;
    baseUnit: string | null;
    conversionFactor: number | null;
    minimumStock: number;
    sellingPrice: number | null;
    category: string | null;
  };

  const drugs: ParsedDrug[] = [];
  const seenSkus = new Set<string>();
  const unknownForms = new Set<string>();
  let skippedBlank = 0;
  let skippedDuplicateSku = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => c === null || c === undefined || c === "")) continue;

    const genericName = trimOrNull(get(row, "genericName"));
    if (!genericName) {
      skippedBlank++;
      continue;
    }

    const sku = trimOrNull(get(row, "sku"));
    if (sku) {
      if (seenSkus.has(sku)) {
        skippedDuplicateSku++;
        continue;
      }
      seenSkus.add(sku);
    }

    const { form, wasUnknown } = normalizeForm(get(row, "form"));
    if (wasUnknown) unknownForms.add(String(get(row, "form")));

    const strengthValue = trimOrNull(get(row, "strengthValue"));
    const strengthUnit = trimOrNull(get(row, "strengthUnit"));
    const strength = strengthValue ? `${strengthValue}${strengthUnit ?? ""}` : null;

    const unit = trimOrNull(get(row, "unit")) || "Pieces";

    drugs.push({
      sku,
      genericName,
      brandName: trimOrNull(get(row, "brandName")),
      manufacturer: trimOrNull(get(row, "manufacturer")),
      form,
      strength,
      unit,
      baseUnit: trimOrNull(get(row, "baseUnit")),
      conversionFactor: toNumberOrNull(get(row, "conversionFactor")),
      minimumStock: toNumberOrNull(get(row, "minimumStock")) ?? 10,
      sellingPrice: toNumberOrNull(get(row, "sellingPrice")),
      category: trimOrNull(get(row, "category")),
    });
  }

  console.log(`\nParsed ${drugs.length} drugs from ${rows.length - 1} data rows.`);
  console.log(`Skipped: ${skippedBlank} blank genericName, ${skippedDuplicateSku} duplicate SKU.`);
  if (unknownForms.size) {
    console.log(`Unrecognized form values mapped to OTHER: ${[...unknownForms].join(", ")}`);
  }
  if (drugs.length === 0) {
    console.error("Nothing to import.");
    process.exit(1);
  }

  if (wipe) {
    const existing = await prisma.drugItem.count();
    console.log(`\nWiping existing formulary (${existing} drugs)...`);
    await prisma.stockAlert.deleteMany({});
    await prisma.storeStock.deleteMany({});
    await prisma.shopStock.deleteMany({});
    await prisma.drugItem.deleteMany({});
    console.log("Existing formulary cleared.");
  }

  console.log(`\nInserting ${drugs.length} drugs...`);
  const { count } = await prisma.drugItem.createMany({
    data: drugs.map((d) => ({
      sku: d.sku,
      genericName: d.genericName,
      brandName: d.brandName,
      manufacturer: d.manufacturer,
      form: d.form as DrugForm,
      strength: d.strength,
      unit: d.unit,
      baseUnit: d.baseUnit,
      conversionFactor: d.conversionFactor,
      minimumStock: d.minimumStock,
      sellingPrice: d.sellingPrice,
      category: d.category,
      isActive: true,
    })),
    skipDuplicates: true,
  });
  console.log(`Inserted ${count} drug items.`);

  const created = await prisma.drugItem.findMany({ select: { id: true } });
  console.log(`Creating store/shop stock rows for ${created.length} drugs...`);
  await prisma.storeStock.createMany({
    data: created.map((d) => ({ drugItemId: d.id, quantity: 0 })),
    skipDuplicates: true,
  });
  await prisma.shopStock.createMany({
    data: created.map((d) => ({ drugItemId: d.id, quantity: 0 })),
    skipDuplicates: true,
  });

  console.log("\nDone.");
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
