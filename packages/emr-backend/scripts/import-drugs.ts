import * as xlsx from "xlsx";
import * as path from "path";
import * as fs from "fs";

function inferForm(drugName: string, unit: string): string {
  const name = (drugName || "").toLowerCase();
  const u = (unit || "").toLowerCase();
  if (name.includes("tab") || u.includes("tab")) return "TABLET";
  if (name.includes("cap") || u.includes("cap")) return "CAPSULE";
  if (name.includes("syr") || u.includes("syr")) return "SYRUP";
  if (name.includes("susp") || u.includes("susp")) return "SUSPENSION";
  if (name.includes("inj") || u.includes("inj") || u.includes("vial") || u.includes("amp")) return "INJECTION";
  if (name.includes("cream")) return "CREAM";
  if (name.includes("oint")) return "OINTMENT";
  if (name.includes("drop")) return "DROPS";
  if (name.includes("inhal")) return "INHALER";
  if (name.includes("supp") || name.includes("pess")) return "SUPPOSITORY";
  if (name.includes("patch")) return "PATCH";
  return "OTHER";
}

function formatText(text: any): string {
  if (!text) return "";
  return text
    .toString()
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .split(' ')
    .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function main() {
  const filePath = path.join(__dirname, "../../../List of Drugs.xlsx");

  if (!fs.existsSync(filePath)) {
    console.error(`❌ Cannot find file at: ${filePath}`);
    process.exit(1);
  }

  console.log(`Loading: ${filePath}`);
  const workbook = xlsx.readFile(filePath);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  
  // Find the actual header row (some Excel files have a title like "LIST OF DRUGS" in row 1)
  const rawArrays = xlsx.utils.sheet_to_json<any[]>(sheet, { header: 1 });
  let headerIndex = 0;
  for (let i = 0; i < Math.min(20, rawArrays.length); i++) {
    const row = rawArrays[i];
    if (row && row.some(cell => typeof cell === 'string' && cell.toUpperCase().includes('DRUG NAME'))) {
      headerIndex = i;
      break;
    }
  }

  // Now parse properly using that row as headers
  const rows = xlsx.utils.sheet_to_json<any>(sheet, { range: headerIndex });
  console.log(`Found ${rows.length} rows (using row ${headerIndex + 1} as headers).`);

  const drugs: any[] = [];

  for (const row of rows) {
    const genericName = row["DRUG NAME"] || row["drug name"] || row["Drug Name"];
    if (!genericName) continue;

    const brandName = row["BRAND"] || row["brand"] || row["Brand"] || null;
    const unit = row["UNIT"] || row["unit"] || row["Unit"] || "Pieces";
    let rawPrice = row["PRICE (N)"] || row["price"] || row["Price"] || row["PRICE"] || 0;

    let sellingPrice = 0;
    if (typeof rawPrice === "string") {
      sellingPrice = parseFloat(rawPrice.replace(/[^\d.]/g, "")) || 0;
    } else if (typeof rawPrice === "number") {
      sellingPrice = rawPrice;
    }

    drugs.push({
      genericName: formatText(genericName),
      brandName: brandName ? formatText(brandName) : null,
      form: inferForm(genericName, unit),
      unit: formatText(unit),
      sellingPrice,
    });
  }

  // Generate a self-contained Node.js script with drugs hardcoded
  const outputPath = path.join(__dirname, "drug-import-runner.js");
  const drugJson = JSON.stringify(drugs, null, 2);

  const script = `// Auto-generated drug import script — run this from Railway shell
// Usage: node scripts/drug-import-runner.js
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const drugs = ${drugJson};

async function run() {
  console.log("Starting import of " + drugs.length + " drugs...");
  let ok = 0, fail = 0;
  for (const d of drugs) {
    try {
      await prisma.drugItem.create({
        data: {
          genericName: d.genericName,
          brandName: d.brandName,
          form: d.form,
          unit: d.unit,
          sellingPrice: d.sellingPrice,
          minimumStock: 10,
          isActive: true,
        }
      });
      ok++;
    } catch(e) {
      if (fail < 3) console.error("Failed:", d.genericName, e.message);
      fail++;
    }
  }
  console.log("\\n✅ Import complete! Added:", ok, "| Failed:", fail);
  await prisma.$disconnect();
}

run().catch(e => { console.error(e); process.exit(1); });
`;

  fs.writeFileSync(outputPath, script, "utf-8");
  console.log(`\n✅ Generated: ${outputPath}`);
  console.log(`\nNext steps:`);
  console.log(`  1. git add . && git commit -m "chore: add drug import runner" && git push`);
  console.log(`  2. In Railway shell: node scripts/drug-import-runner.js`);
}

main();
