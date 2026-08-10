import * as xlsx from "xlsx";
import { PrismaClient, ServiceCategory } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_FILE_PATH = "./scripts/data/hospital-services.xlsx";

const VALID_CATEGORIES = new Set(Object.values(ServiceCategory) as string[]);

function normalizeHeader(h: any): string {
  return String(h ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

const HEADER_MAP: Record<string, string> = {
  name: "name",
  category: "category",
  price: "price",
  code: "code",
  description: "description",
};

function normalizeCategory(raw: any): string | null {
  const norm = String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "_");
  return VALID_CATEGORIES.has(norm) ? norm : null;
}

function trimOrNull(v: any): string | null {
  const s = String(v ?? "").trim();
  return s ? s : null;
}

function toNumberOrNull(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

async function main() {
  const filePath = process.argv[2] || DEFAULT_FILE_PATH;

  console.log(`Loading: ${filePath}`);
  const workbook = xlsx.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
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

  const required = ["name", "category", "price"];
  const missingRequired = required.filter((f) => colIndex[f] === undefined);
  if (missingRequired.length) {
    console.error(`Missing required column(s) in header row: ${missingRequired.join(", ")}`);
    console.error("Header row was:", JSON.stringify(headerRow));
    process.exit(1);
  }

  const get = (row: any[], field: string) =>
    colIndex[field] !== undefined ? row[colIndex[field]] : undefined;

  type ParsedService = {
    name: string;
    category: string;
    price: number;
    code: string | null;
    description: string | null;
  };

  const services: ParsedService[] = [];
  const seenNames = new Set<string>();
  const invalidCategoryRows: string[] = [];
  const missingPriceRows: string[] = [];
  let skippedBlank = 0;
  let skippedDuplicateName = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => c === null || c === undefined || c === "")) continue;

    const name = trimOrNull(get(row, "name"));
    if (!name) {
      skippedBlank++;
      continue;
    }

    const key = name.toUpperCase();
    if (seenNames.has(key)) {
      skippedDuplicateName++;
      continue;
    }
    seenNames.add(key);

    const category = normalizeCategory(get(row, "category"));
    if (!category) {
      invalidCategoryRows.push(`${name} (category: ${get(row, "category")})`);
      continue;
    }

    const price = toNumberOrNull(get(row, "price"));
    if (price === null) {
      missingPriceRows.push(name);
      continue;
    }

    services.push({
      name,
      category,
      price,
      code: trimOrNull(get(row, "code")),
      description: trimOrNull(get(row, "description")),
    });
  }

  console.log(`\nParsed ${services.length} services from ${rows.length - 1} data rows.`);
  console.log(`Skipped: ${skippedBlank} blank name, ${skippedDuplicateName} duplicate name.`);
  if (invalidCategoryRows.length) {
    console.error(`Skipped ${invalidCategoryRows.length} row(s) with invalid category:\n  ${invalidCategoryRows.join("\n  ")}`);
  }
  if (missingPriceRows.length) {
    console.error(`Skipped ${missingPriceRows.length} row(s) with missing price:\n  ${missingPriceRows.join("\n  ")}`);
  }
  if (services.length === 0) {
    console.error("Nothing to import.");
    process.exit(1);
  }

  // ── Wipe existing services ────────────────────────────────────────────────
  // Services referenced by historical records (investigations, invoice lines,
  // wards, hmo authorizations) can't be hard-deleted (FK restrict on
  // Investigation.serviceId). For those, deactivate + rename instead so they
  // vanish from active pickers but historical records stay intact.
  const existing = await prisma.service.findMany({ select: { id: true, name: true } });
  console.log(`\nClearing ${existing.length} existing services...`);
  let hardDeleted = 0;
  let archived = 0;
  for (const svc of existing) {
    try {
      await prisma.service.delete({ where: { id: svc.id } });
      hardDeleted++;
    } catch (err: any) {
      if (err.code === "P2003") {
        await prisma.service.update({
          where: { id: svc.id },
          data: {
            isActive: false,
            name: `[ARCHIVED] ${svc.name} (${svc.id.slice(0, 8)})`,
            code: null,
          },
        });
        archived++;
      } else {
        throw err;
      }
    }
  }
  console.log(`Hard-deleted ${hardDeleted}, archived (in use by historical records) ${archived}.`);

  console.log(`\nInserting ${services.length} services...`);
  const { count } = await prisma.service.createMany({
    data: services.map((s) => ({
      name: s.name,
      code: s.code,
      category: s.category as ServiceCategory,
      price: s.price,
      description: s.description,
      isActive: true,
    })),
    skipDuplicates: true,
  });
  console.log(`Inserted ${count} services.`);

  console.log("\nDone.");
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
