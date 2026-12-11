import { Workbook, CellValue } from "exceljs";
import { stat } from "node:fs/promises";
function scalar(v: CellValue): string | number | boolean | Date | undefined {
  if (v == null) return undefined;
  if (v instanceof Date || typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if ("formula" in v || "sharedFormula" in v) {
    if (v.result === undefined) throw new Error("Catalogue formula lacks cached result");
    return scalar(v.result);
  }
  if ("richText" in v) return v.richText.map(p => p.text).join("");
  if ("hyperlink" in v) return v.text;
  throw new Error("Unsupported catalogue cell");
}
export async function readCatalogue(file: string, preferred?: string) {
  if (!/\.xlsx$/i.test(file)) throw new Error("Only .xlsx files supported");
  const info = await stat(file);
  if (!info.isFile() || info.size > 10*1024*1024) throw new Error("Invalid catalogue file or size above 10 MB");
  const book = new Workbook();
  await book.xlsx.readFile(file);
  const sheet = (preferred && book.getWorksheet(preferred)) || book.worksheets[0];
  if (!sheet) throw new Error("No worksheet");
  if (sheet.rowCount > 50000 || sheet.columnCount > 200) throw new Error("Catalogue exceeds supported dimensions");
  const rows: any[][] = [];
  for (let i=1;i<=sheet.rowCount;i++) {
    const row=sheet.getRow(i);
    rows.push(Array.from({length:sheet.columnCount},(_,j)=>scalar(row.getCell(j+1).value)));
  }
  return {sheetName:sheet.name, rows};
}
export function catalogueObjects(rows: any[][]) {
  if (!rows.length) return [];
  const seen=new Set<string>();
  const headers=rows[0].map(value=>{
    const base=value==null||value===""?"__EMPTY":String(value);
    let name=base, n=1;
    while(seen.has(name)) name=base+"_"+n++;
    seen.add(name);return name;
  });
  return rows.slice(1).filter(r=>r.some(v=>v!=null&&v!=="")).map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]??""])));
}
