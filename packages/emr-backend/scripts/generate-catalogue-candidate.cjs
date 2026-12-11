const fs=require("node:fs");
if(process.env.GITHUB_ACTIONS!=="true") throw Error("Disposable CI only");
const root="packages/emr-backend/";
fs.copyFileSync(root+"scripts/catalogue-reader.candidate.ts",root+"src/lib/catalogueReader.ts");
function rewrite(file,oldImport,newImport,pattern,replacement){
 const p=root+file,s=fs.readFileSync(p,"utf8");
 if(!s.includes(oldImport)||!pattern.test(s)) throw Error("Unexpected source: "+file);
 fs.writeFileSync(p,s.replace(oldImport,newImport).replace(pattern,replacement));
}
rewrite("scripts/import-drugs.ts",'import * as xlsx from "xlsx";','import { readCatalogue } from "../src/lib/catalogueReader";',/const workbook = xlsx\.readFile\(filePath\);[\s\S]*?const rows = xlsx\.utils\.sheet_to_json<any\[\]>\(sheet, \{ header: 1 \}\);/,'const {sheetName, rows} = await readCatalogue(filePath, DEFAULT_SHEET_NAME);\n  console.log("Using sheet: "+sheetName);');
rewrite("scripts/import-services.ts",'import * as xlsx from "xlsx";','import { readCatalogue } from "../src/lib/catalogueReader";',/const workbook = xlsx\.readFile\(filePath\);[\s\S]*?const rows = xlsx\.utils\.sheet_to_json<any\[\]>\(sheet, \{ header: 1 \}\);/,'const {sheetName, rows} = await readCatalogue(filePath);\n  console.log("Using sheet: "+sheetName);');
for(const file of ["src/scripts/seedDrugs.ts","src/scripts/seedServices.ts"]){
 rewrite(file,'import * as XLSX from "xlsx";','import { readCatalogue, catalogueObjects } from "../lib/catalogueReader";',/const workbook = XLSX\.readFile\(xlsxPath\);[\s\S]*?const rows: any\[\] = XLSX\.utils\.sheet_to_json\(sheet, \{ defval: "" \}\);/,'const {sheetName, rows: table} = await readCatalogue(xlsxPath);\n  console.log("Using sheet: "+sheetName);\n  const rows = catalogueObjects(table);');
}
const manifest=root+"package.json", p=JSON.parse(fs.readFileSync(manifest,"utf8"));
delete p.dependencies.xlsx;
fs.writeFileSync(manifest,JSON.stringify(p,null,2)+"\n");
