// Build the approved Cloud routes from the same page source used by client-horama.
const {readFileSync,writeFileSync,mkdirSync}=require("node:fs");
const {createHash}=require("node:crypto");
const {join}=require("node:path");
const ts=require("typescript");
const source=join(__dirname,"../../packages/emr-web/src/app/(dashboard)");
const output=join(__dirname,"lib/horama/generated");
const pages=[
 {path:"staff/incidents/page.tsx",output:"staff-incidents.js",blob:"356dd8cd8b065de37df9d58e898170e3c4788b17"},
 {path:"staff/handovers/page.tsx",output:"staff-handovers.js",blob:"d6dcca8cbd97c1d37560c6f3910836e696fc76a2"},
 {path:"admin/handovers/page.tsx",output:"admin-handovers.js",blob:"5fa2bd35bdda54616b1c08104f5b43155deffc7d"},
 {path:"admin/services/page.tsx",output:"services.js",blob:"086d24fdb57837df40fc5deee97d645c40ef9b77"},
 {path:"../../components/HandoverViewModal.tsx",output:"handover-modal.js",blob:"4fddbcc4062b9334c7d73019e74131c1bd385378"},
 {path:"admin/page.tsx",output:"admin-dashboard.js",blob:"33522345a7a4baf379238adf6c604b3ee0a99494"},
 {path:"admin/incidents/page.tsx",output:"admin-incidents.js",blob:"2ac691e01bc30b5fc2f5d9abfd4481c0dcc2286d"},
 {path:"admin/theater-rooms/page.tsx",output:"theater-rooms.js",blob:"2c9f2d205dd13ae0ae9cc4b5bb8cdb93278fad7d"},
 {path:"../../components/SearchableSelect.tsx",output:"searchable-select.js",blob:"9d21ca2bc2ca3993b88810239055cdb61c9e1d2f"},
 {path:"../../lib/search.ts",output:"search.js",blob:"d7e025e8d5db928316bc1a8d654bd40906904244"}
];
const imports={
 "@/lib/api":"../adapter.js",
 "@/components/TopBar":"../adapter.js",
 "next/link":"../link.js",
 "@/lib/api/theater":"../adapter.js",
 "@/components/SearchableSelect":"./searchable-select.js",
 "@/lib/search":"./search.js",
 "@/components/HandoverViewModal":"./handover-modal.js",
 "@/store/authStore":"../adapter.js"
};
mkdirSync(output,{recursive:true});
for(const page of pages){
 const original=readFileSync(join(source,page.path),"utf8");
 const hash=createHash("sha1").update("blob "+Buffer.byteLength(original)+"\0").update(original).digest("hex");
 if(hash!==page.blob)throw Error("Review the Horama reference before updating "+page.path);
 let adapted=original.replace(/from "(.*?)"/g,(statement,path)=>imports[path]?'from "'+imports[path]+'"':statement);
 // The existing Cloud policy forbids suspension of ADMIN and PROPRIETOR accounts.
 if(page.path==="admin/page.tsx")adapted=adapted.replace('<button className={`btn btn-sm ${u.isActive ? "btn-danger" : "btn-secondary"}`} onClick={() => toggleActive(u.id, u.isActive)}>','<button disabled={u.canChangeAccess === false} className={`btn btn-sm ${u.isActive ? "btn-danger" : "btn-secondary"}`} onClick={() => toggleActive(u.id, u.isActive).catch(e => alert(e.message))}>');
 if(page.path==="admin/page.tsx")adapted=adapted.replace('{u.isActive ? "Active" : "Inactive"}','{u.displayStatus ?? (u.isActive ? "Active" : "Inactive")}');
 if(page.path==="staff/handovers/page.tsx"){
  adapted=adapted.replace("h.submittedById === user?.id","h.mine").replace("viewing.submittedById !== user?.id","!viewing.mine");
 }
 if(page.path==="admin/services/page.tsx"){
  adapted=adapted.replace(/  const handleDelete[\s\S]*?\n  const setF/, "  const setF")
   .replace(/<button[^>]*onClick=\{\(\) => handleDelete\(s\)\}[^>]*>[\s\S]*?<\/button>/,"")
   .replace('onClick={() => openEdit(s)}','disabled={s.category==="REGISTRATION"} onClick={() => openEdit(s)}')
   .replace('onClick={() => toggleActive(s)}','disabled={s.category==="REGISTRATION"} onClick={() => toggleActive(s)}')
   .replace('value={form.category}','value={form.category} disabled={!!editService}')
   .replace('CATEGORIES.map((c) => <option key={c} value={c}>','CATEGORIES.filter(c=>c!=="REGISTRATION").map((c) => <option key={c} value={c}>');
 }
 const result=ts.transpileModule(adapted,{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX},
  fileName:page.path,reportDiagnostics:true
 });
 const errors=result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error);
 if(errors.length)throw Error(ts.flattenDiagnosticMessageText(errors[0].messageText,"\n"));
 writeFileSync(join(output,page.output),"// Generated from "+page.path+"\n"+result.outputText);
}
