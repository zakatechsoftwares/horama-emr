import * as xlsx from "xlsx";
import * as path from "path";
import * as fs from "fs";

function inferForm(drugName: string): string {
  const name = (drugName || "").toLowerCase();
  if (name.includes("tab")) return "TABLET";
  if (name.includes("cap")) return "CAPSULE";
  if (name.startsWith("syr") || name.includes("syrup")) return "SYRUP";
  if (name.includes("susp")) return "SUSPENSION";
  if (name.includes("inj") || name.includes("vial") || name.includes("ampoule") || name.includes("ampoul") || name.startsWith("iv ") || name.startsWith("im ")) return "INJECTION";
  if (name.includes("cream")) return "CREAM";
  if (name.includes("oint")) return "OINTMENT";
  if (name.includes("drop") || name.includes("gutte")) return "DROPS";
  if (name.includes("inhal")) return "INHALER";
  if (name.includes("supp") || name.includes("pess") || name.includes("pessaries")) return "SUPPOSITORY";
  if (name.includes("patch")) return "PATCH";
  return "OTHER";
}

function formatText(text: any): string {
  if (!text) return "";
  return text.toString().trim().replace(/\s+/g, ' ')
    .toLowerCase().split(' ')
    .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function main() {
  const filePath = path.join(__dirname, "../../../List of Drugs.xlsx");
  if (!fs.existsSync(filePath)) { console.error(`❌ File not found: ${filePath}`); process.exit(1); }

  console.log(`Loading: ${filePath}`);
  const workbook = xlsx.readFile(filePath);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];

  // Read as raw 2D array - most reliable approach
  const allRows = xlsx.utils.sheet_to_json<any[]>(sheet, { header: 1 });
  console.log(`Total rows in sheet: ${allRows.length}`);

  // Print first 8 rows for debugging
  for (let i = 0; i < Math.min(8, allRows.length); i++) {
    console.log(`Row ${i}: ${JSON.stringify(allRows[i])}`);
  }

  // Find the header row — look for row with DRUG NAME (or similar) as a cell
  let headerRowIdx = -1;
  let drugCol = -1, brandCol = -1, unitCol = -1, priceCol = -1;

  for (let i = 0; i < Math.min(20, allRows.length); i++) {
    const row = allRows[i] || [];
    for (let j = 0; j < row.length; j++) {
      const cell = String(row[j] || "").toUpperCase().trim().replace(/\s+/g, ' ');
      if (cell === "DRUG NAME" || cell === "DRUG") {
        headerRowIdx = i;
        drugCol = j;
        // Now find other columns in the same row
        for (let k = 0; k < row.length; k++) {
          const c = String(row[k] || "").toUpperCase().trim();
          if (c.includes("BRAND")) brandCol = k;
          if (c === "UNIT") unitCol = k;
          if (c.includes("PRICE")) priceCol = k;
        }
        console.log(`\nHeader row at index ${i}: Drug=${drugCol} Brand=${brandCol} Unit=${unitCol} Price=${priceCol}`);
        break;
      }
    }
    if (headerRowIdx !== -1) break;
  }

  if (headerRowIdx === -1) {
    console.log("\n⚠️  Could not find 'DRUG NAME' header. Using column 0 as drug name (all rows from index 1).");
    headerRowIdx = 0;
    drugCol = 0;
  }

  const drugs: any[] = [];
  // Category-like names to skip (section headers in the Excel)
  const skipNames = new Set(["drug name", "updated tariff may 2025", "list of drugs", "drug", ""]);

  for (let i = headerRowIdx + 1; i < allRows.length; i++) {
    const row = allRows[i];
    if (!row) continue;
    const rawName = String(row[drugCol] || "").trim();
    if (!rawName || skipNames.has(rawName.toLowerCase())) continue;

    const rawBrand = brandCol >= 0 ? String(row[brandCol] || "").trim() : "";
    const rawUnit = unitCol >= 0 ? String(row[unitCol] || "").trim() : "Pieces";
    const rawPrice = priceCol >= 0 ? row[priceCol] : 0;

    let sellingPrice = 0;
    if (typeof rawPrice === "string") sellingPrice = parseFloat(rawPrice.replace(/[^\d.]/g, "")) || 0;
    else if (typeof rawPrice === "number") sellingPrice = rawPrice;

    drugs.push({
      genericName: formatText(rawName),
      brandName: rawBrand ? formatText(rawBrand) : null,
      form: inferForm(rawName),
      unit: rawUnit ? formatText(rawUnit) : "Pieces",
      sellingPrice,
    });
  }

  console.log(`\n✅ Parsed ${drugs.length} drugs.`);

  if (drugs.length === 0) {
    console.error("❌ No drugs parsed! Check the debug rows printed above.");
    process.exit(1);
  }

  const makeScript = (slice: any[]) =>
`const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const drugs = ${JSON.stringify(slice)};
(async () => {
  let ok = 0, fail = 0;
  console.log('Importing', drugs.length, 'drugs...');
  for (const d of drugs) {
    try {
      await prisma.drugItem.create({ data: { genericName: d.genericName, brandName: d.brandName, form: d.form, unit: d.unit, sellingPrice: d.sellingPrice, minimumStock: 10, isActive: true } });
      ok++;
    } catch(e) { if (fail < 3) console.error('Failed:', d.genericName, e.message); fail++; }
  }
  console.log('Done! Added:', ok, '| Failed:', fail);
  await prisma.$disconnect();
})().catch(e => { console.error(e); process.exit(1); });
`;

  const mid = Math.ceil(drugs.length / 2);
  const out1 = path.join(process.cwd(), "drug-import-part1.js");
  const out2 = path.join(process.cwd(), "drug-import-part2.js");
  fs.writeFileSync(out1, makeScript(drugs.slice(0, mid)));
  fs.writeFileSync(out2, makeScript(drugs.slice(mid)));

  const kb1 = Math.round(fs.statSync(out1).size / 1024);
  const kb2 = Math.round(fs.statSync(out2).size / 1024);
  console.log(`\n📁 Part 1: ${out1} (${kb1}KB, ${mid} drugs)`);
  console.log(`📁 Part 2: ${out2} (${kb2}KB, ${drugs.length - mid} drugs)`);
  console.log(`\n=== RAILWAY INSTRUCTIONS ===`);
  console.log(`In Railway shell, run for each part:`);
  console.log(`  cat > p.js << 'EOF'`);
  console.log(`  [paste part file contents]`);
  console.log(`  EOF`);
  console.log(`  node p.js`);
}

main();
