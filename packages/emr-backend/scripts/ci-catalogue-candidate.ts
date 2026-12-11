import assert from "node:assert/strict";
import { Workbook } from "exceljs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCatalogue, catalogueObjects } from "../src/lib/catalogueReader";
async function main(){
 const dir=await mkdtemp(join(tmpdir(),"catalogue-ci-"));
 try{
  const file=join(dir,"synthetic.xlsx"), book=new Workbook();
  book.addWorksheet("Other").addRow(["unused"]);
  const sheet=book.addWorksheet("Catalogue");
  sheet.addRow(["Name","Price","Code","Notes"]);
  sheet.addRow(["Synthetic service",1250,"0001",null]);
  sheet.addRow(["Synthetic item",{formula:"100+25",result:125},"0002",{richText:[{text:"Test"},{text:" note"}]}]);
  await book.xlsx.writeFile(file);
  const table=await readCatalogue(file,"Catalogue");
  assert.equal(table.sheetName,"Catalogue");
  assert.equal(table.rows[1][1],1250);
  assert.equal(table.rows[1][2],"0001");
  assert.equal(table.rows[2][1],125);
  assert.equal(table.rows[2][3],"Test note");
  assert.deepEqual(catalogueObjects(table.rows)[0],{Name:"Synthetic service",Price:1250,Code:"0001",Notes:""});
  assert.equal((await readCatalogue(file)).sheetName,"Other");
  console.log("[catalogue] PASS synthetic worksheet, numbers, text codes, cached formula, rich text, blanks");
 }finally{await rm(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
