// Cloud keeps clinical writes behind its existing staff actions and hospital membership.
function remove(source,start,end){
 const first=source.indexOf(start);
 const last=source.indexOf(end,first+start.length);
 if(first<0||last<0)throw Error("Horama clinical source changed near "+start);
 return source.slice(0,first)+source.slice(last);
}

module.exports=function adaptClinical(path,source){
 if(path==="radiology/queue/page.tsx"){
  // The Horama Cloud build already hides the scanner with {!CLOUD && …}; unwrap that so the
  // removals below see the original markup.
  source=source.replace(/^import \{ CLOUD \} from "@\/lib\/hospital";\n/m,"")
   .replace(/^\s*\{\/\* Zakatech EMR Cloud: no scanner link[^\n]*\n/m,"")
   .replace("{!CLOUD && <button","<button")
   .replace(/(GE Voluson Scanner Integration\s*<\/button>)\}/,"$1")
   .replace("{!CLOUD && showVolusonModal && (","{showVolusonModal && (");
  return remove(source,"        {/* Voluson Integration Modal */}","      </div>").replace(/^import .*(?:Radio \}|VolusonIntegrationModal|useWebSocket|NotificationType|DebtBadge|useSessionState).*\n/gm,"")
   .replace(/useSessionState\("[^"]+", /g,"useState(")
   .replace(/^  const \[showVolusonModal.*\n|^  useWebSocket.*\n/gm,"")
   .replace(/<DebtBadge[^>]+\/>/g,"")
   .replace(/<button\b(?:(?!<\/button>)[\s\S])*?onClick=\{\(\) => setShowVolusonModal\(true\)\}[\s\S]*?<\/button>/,"")

   .replace("Pending Scans","Pending Reports")
   .replace(/href=\{\x60\/radiology\/result\/\$\{inv.id\}\x60\}/, 'href={"/radiology?investigationId="+encodeURIComponent(inv.id)}')
   .replace('[], isLoading, refetch','[], isLoading, refetch, error')
   .replace('{isLoading ? (', '{error ? (<tr><td colSpan={7} role="alert">{error.message}</td></tr>) : isLoading ? (');
 }
 if(path==="nurse/ward/page.tsx"){
  return source.replace(/^import .*(?:useWebSocket|@emr\/shared).*\n/gm,"")
   .replace(/  useWebSocket\(\{[\s\S]*?\}\);\n/,"")
   .replace("[], refetch","[], isLoading, error")
   .replace('api.get("/wards")','api.get("/wards/board")')
   .replace('{wards.length === 0 && (','{isLoading && <p role="status">Loading ward board…</p>}\n        {error && <p role="alert">{error.message}</p>}\n        {!isLoading && !error && wards.length === 0 && (')
   .replace("No wards configured. Contact admin to set up hospital wards.","No wards are assigned to your account.")
   .replace('bed.status === "MAINTENANCE" ? "Under maintenance" : "Ready for admission"','bed.status === "MAINTENANCE" ? "Under maintenance" : bed.status === "OCCUPIED" ? "Occupied" : "Ready for admission"');
 }
 if(!["doctor/inpatients/page.tsx","laboratory/queue/page.tsx","pharmacy/page.tsx"].includes(path))return source;
 // Keep patient search terms in memory only.
 source=source.replace(/^import .*(?:useSessionState|DebtBadge|useWebSocket|@emr\/shared|useLabResultsPrint|react-hot-toast|authStore).*\n/gm,"")
  .replace(/useSessionState(<[^>]*>)?\("[^"]+", /g,"useState$1(")
  .replace(/<DebtBadge[^>]+\/>/g,"");
 if(path==="doctor/inpatients/page.tsx"){
  // The separate portal serves only active admissions through its own API.
  source=remove(source,"  // A transfer releases","  const filteredAdmissions")
   .replace("[...admissions, ...pending].filter","admissions.filter")
   .replace(/<div className="section-subtitle">.*waiting\.isError.*<\/div>/,'<div className="section-subtitle">{admissions.length} patient(s) currently admitted</div>')
   .replace("!waiting.isLoading && ","")
   .replace('{adm.status === "PENDING_BED_ASSIGNMENT" ? "Open Chart" : "Start Ward Round"}',"Start Ward Round")
   .replace('adm.bed?.ward.name ?? adm.ward?.name','adm.bed?.ward.name')
   .replace('{adm.ward?.name ?? "Ward unassigned"} · Awaiting bed assignment','Unassigned')
   .replace('Inpatient Admissions','Active Admissions')
   .replace('No matching admissions found.', 'No active admissions found.');
  return source.replace('<div style={{ overflowX: "auto" }}>','<div className="doctor-inpatients-table" style={{ overflowX: "auto" }}>')
   .replace("admissionType: string;","admissionType: string | null;")
   .replace("[], isLoading","[], isLoading, error")
   .replace("{!isLoading && filteredAdmissions.length",'{error && <tr><td colSpan={5} role="alert">{error.message}</td></tr>}\n                {!isLoading && !error && filteredAdmissions.length')
   .replace(/<span style=\{\{ fontSize: "0.75rem", padding: "2px 6px"[\s\S]*?\{adm.admissionType\}\s*<\/span>/,"")
   .replace(/\{adm.hasDraft \? \([\s\S]*?Start Ward Round\s*<\/Link>\s*\)\}/,
    '<Link href={"/rounds?admissionId="+encodeURIComponent(adm.id)} className="btn btn-primary btn-sm">Ward Round</Link>');
 }
 if(path==="laboratory/queue/page.tsx"){
  source=remove(source,"  const alertLabStaff","  const urgencyColor");
  source=remove(source,"  // Printing:","  // One row per patient");
  source=source.replace('  const { user } = useAuthStore();\n',"")
   .replace(' | "disputed"',"")
   .replace('  const disputedQuery = activeTab === "disputed" ? "&isDisputed=true" : "";\n',"")
   .replace("${disputedQuery}","")
   .replace('activeDiscipline !== "ALL" && activeDiscipline !== "UNCLASSIFIED"','activeDiscipline !== "ALL"')
   .replace("    {printElement}","")
   .replace(/          <button[^\n]*\n[^\n]*activeTab === "disputed"[\s\S]*?<\/button>\n/,"")
   .replace(/<td onClick=\{\(e\) => e.stopPropagation\(\)\}>\s*\{activeTab === "completed"[\s\S]*?<\/td>/,
    '<td><button className="btn btn-secondary btn-sm" aria-expanded={isExpanded} onClick={e=>{e.stopPropagation();toggleExpand(group.key)}}>{isExpanded?"Hide tests":"Show tests"}</button></td>')
   .replace(/<th style=\{\{ width: 36 \}\}>[\s\S]*?<\/th>/,"")
   .replace(/<td>\s*\{inv.status === "COMPLETED" && \([\s\S]*?<\/td>/,"")
   .replace(/<Link href=\{\x60\/laboratory\/result\/\$\{inv.id\}\x60\}[\s\S]*?<\/Link>/,
    '{inv.nextStep ? <Link href={inv.nextStep==="template"?"/laboratory?investigationId="+encodeURIComponent(inv.id):"/departments?"+new URLSearchParams({op:inv.nextStep,investigationId:inv.id})} className="btn btn-primary btn-sm">{{"lab.collect":"Collect specimen",template:"Enter result","lab.review":"Review result"}[inv.nextStep]}</Link> : inv.status === "PARTIAL" ? "Awaiting verification" : "—"}')
   .replace("  id: string;","  id: string;\n  nextStep?: string;")
   .replace("refetch: refetchOpen","refetch: refetchOpen, error: openError")
   .replace('<TopBar title="Laboratory Queue" subtitle="Manage test requests and results" />',
    '<TopBar title="Laboratory Queue" subtitle="Manage test requests and results" />\n      {(isCompletedTab ? completed.error : openError) && <p role="alert">The laboratory queue could not be loaded. Refresh and try again.</p>}');
  return source;
 }
 source=remove(source,"// Same formula billing","function formLabel");
 source=remove(source,'  const { data: dashboard }','  const filtered =');
 source=remove(source,"  const handleDispenseAll","  return (\n    <>");
 source=source.replace("useQuery, useQueryClient","useQuery")
  .replace("  const qc = useQueryClient();\n","")
  .replace(/^  const \[dispensingAll.*\n|^  const \[error.*\n/gm,"")
  .replace(/          <div className="glass animate-fade-up" style=\{\{ padding: 12 \}\}>\n[^\n]*>Dispensed Today<\/div>[\s\S]*?<\/div>\n          <\/div>\n/,"")
  .replace(/<Link href="\/pharmacy\/dashboard"[^>]*>[\s\S]*?<\/Link>/,"")
  .replace('repeat(4,1fr)','repeat(3,1fr)')
  .replace('{dashboard?.pendingRx ?? "—"}','{pending?.total ?? "—"}')
  .replace("  const filtered =", '  const { data: pending } = useQuery({queryKey:["pharmacy-pending-total"],queryFn:()=>api.get("/prescriptions?status=PENDING&page=1&limit=1").then(r=>r.data),refetchInterval:60000});\n  const filtered =')
  .replace("refetch: refetchOpen","refetch: refetchOpen, error: openError")
  .replace("{error && (","{(isDispensedTab ? dispensed.error : openError) && (")
  .replace("⚠️ {error}","The prescription queue could not be loaded. Refresh and try again.")
  .replace(/\{rx.status !== "DISPENSED" && \(\s*<button[\s\S]*?<\/button>\s*\)\}/,"")
  .replace(/\{getPacksNeeded\([^}]+\)\}/,"{line.quantity}")
  .replace(/<span style=\{\{ fontWeight: 600, minWidth: 90[\s\S]*?<\/span>/,"")
  .replace(/                <div style=\{\{ display: "flex", justifyContent: "flex-end"[\s\S]*?<\/span>\s*<\/div>/,"")
  .replace('rx.encounter.patient.paymentType.replace','(rx.encounter.patient.paymentType || "—").replace');
 return source;
};
