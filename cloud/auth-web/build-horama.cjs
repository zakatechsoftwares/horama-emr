// Build the approved Cloud routes from the same page source used by client-horama.
const {readFileSync,writeFileSync,mkdirSync}=require("node:fs");
const {createHash}=require("node:crypto");
const {join}=require("node:path");
const ts=require("typescript");
const source=join(__dirname,"../../packages/emr-web/src/app/(dashboard)");
const output=join(__dirname,"lib/horama/generated");
const adaptClinical=require("./adapt-horama-clinical.cjs");
const pages=[
 {path:"radiology/queue/page.tsx",output:"radiology-queue.js",blob:"c8c8b94430e1f4f355a6c0b785cc7e4389522a88"},
 {path:"nurse/ward/page.tsx",output:"ward-board.js",blob:"3af529d7a6cb2628a5ae52f298e3dfdd67302128"},
 {path:"../../components/LatestDiagnosis.tsx",output:"latest-diagnosis.js",blob:"655eef2c3d9c7bf7719e5395f024efcef75e20ac"},
 {"path":"doctor/inpatients/page.tsx","output":"doctor-inpatients.js","blob":"7c860d4d291345b15a1945320216d89e19b367a8"},
 {"path":"laboratory/queue/page.tsx","output":"lab-queue.js","blob":"303c8e6245c146b72f6a35289104a40983fe2721"},
 {"path":"pharmacy/page.tsx","output":"pharmacy-queue.js","blob":"554120d98d58d3bb6eb851d8c71e36d5386185cb"},
 {"path":"../../components/ShowOlderToggle.tsx","output":"show-older.js","blob":"31a09452f2939c7b5dbf0229566b9e0559b77977"},
 {"path":"../../hooks/usePagedList.ts","output":"paged-list.js","blob":"9330231fd665489554e78c23d494dae0532651cd"},
 {path:"reception/page.tsx",output:"reception.js",blob:"ee3e0b6d4b36fcae8953a0da54db09dd92aadeb3"},
 {path:"laboratory/page.tsx",output:"lab-dashboard.js",blob:"5252758d6704171119e41f10411dfea34e3f0930"},
 {path:"radiology/page.tsx",output:"radiology-dashboard.js",blob:"93b893fd7a2724c22acf3f5db4982d697a79d7ae"},
 {path:"admin/hmo/page.tsx",output:"hmo-companies.js",blob:"9d06685439be4d1d8c8c05aada52eb1dba19827e"},
 {path:"pharmacy/alerts/page.tsx",output:"stock-alerts.js",blob:"7f5423ac48c0a80333ad198fd53db31bccb6f9e3"},
 {path:"../../lib/groupByPatientAndDate.ts",output:"patient-date-groups.js",blob:"0c0b103a7fcbb413c645aa30139f5335c00f7185"},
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
 "@/components/LatestDiagnosis":"./latest-diagnosis.js",
 "@/components/ShowOlderToggle":"./show-older.js",
 "@/hooks/usePagedList":"./paged-list.js",
 "@/lib/api":"../adapter.js",
 "@/components/TopBar":"../adapter.js",
 "next/link":"../link.js",
 "@/lib/api/theater":"../adapter.js",
 "@/components/SearchableSelect":"./searchable-select.js",
 "@/lib/search":"./search.js",
 "@/components/HandoverViewModal":"./handover-modal.js",
 "@/store/authStore":"../adapter.js",
 "@/lib/groupByPatientAndDate":"./patient-date-groups.js",
 "next/navigation":"../navigation.js"
};
mkdirSync(output,{recursive:true});
for(const page of pages){
 const original=readFileSync(join(source,page.path),"utf8");
 const hash=createHash("sha1").update("blob "+Buffer.byteLength(original)+"\0").update(original).digest("hex");
 if(hash!==page.blob)throw Error("Review the Horama reference before updating "+page.path);
 let adapted=adaptClinical(page.path,original).replace(/from "(.*?)"/g,(statement,path)=>imports[path]?'from "'+imports[path]+'"':statement);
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
 // Cloud dashboards refresh from the tenant API at the same interval as the source pages.
 if(["reception/page.tsx","laboratory/page.tsx","radiology/page.tsx"].includes(page.path)){
  adapted=adapted.replace(/^import .*@\/hooks\/useWebSocket.*\n|^import .*NotificationType.*\n|^  useWebSocket\(.*\n/gm,"");
 }
 if(page.path==="reception/page.tsx"){
  adapted=adapted.replace(/^import .*@\/components\/DebtBadge.*\n/m,"").replace("<DebtBadge patientId={v.patient.id} />","")
   .replace('href={`/reception/patients/${v.patient.id}`}', 'href={`/clinical?number=${encodeURIComponent(v.patient.hospitalNumber)}`}')
   .replace('new Date().toISOString().split("T")[0]','new Date().toLocaleDateString("en-CA",{timeZone:"Africa/Lagos"})');
 }
 if(page.path==="laboratory/page.tsx"){
  adapted=adapted.replace(/<Link href="\/laboratory\/antibiotics"[\s\S]*?<\/Link>/,"");
 }
 if(page.path==="admin/hmo/page.tsx"){
  adapted=adapted.replace('  createdAt: string;', '  createdAt: string;\n  isActive: boolean;')
   .replace('Are you sure you want to delete the HMO company','Are you sure you want to change access for the HMO company')
   .replace('await api.delete(`/hmo/companies/${company.id}`);','await api.patch(`/hmo/companies/${company.id}`,{isActive:!company.isActive});')
   .replace('>Delete</button>', '>{c.isActive?"Deactivate":"Activate"}</button>')
   .replace(/>\s*Delete\s*<\/button>/,'>{c.isActive?"Deactivate":"Activate"}</button>')
   .replace("Failed to delete HMO company.","Failed to update HMO company.");
 }
 if(page.path==="radiology/page.tsx")adapted=adapted.replace("Pending Scans","Pending Reports");
 if(page.path==="pharmacy/alerts/page.tsx")adapted=adapted.replace(', "FAST_MOVING", "SLOW_MOVING"','').replace("<th>Time</th>","<th>Checked at</th>");
 if(page.output==="paged-list.js")adapted=adapted.replace("    items,","    items,\n    error: query.error,");
 const result=ts.transpileModule(adapted,{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX},
  fileName:page.path,reportDiagnostics:true
 });
 const errors=result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error);
 if(errors.length)throw Error(ts.flattenDiagnosticMessageText(errors[0].messageText,"\n"));
 writeFileSync(join(output,page.output),"// Generated from "+page.path+"\n"+result.outputText);
}
