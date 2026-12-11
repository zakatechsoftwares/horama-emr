const fs = require("node:fs");
const {spawnSync} = require("node:child_process");
fs.mkdirSync("audit-output",{recursive:true});
for(const scope of ["all","runtime"]){
 const args=["audit","--json",...(scope==="runtime"?["--omit=dev"]:[])];
 const r=spawnSync("npm",args,{encoding:"utf8",timeout:120000,maxBuffer:16*1024*1024});
 let report;
 try{report=JSON.parse(r.stdout||"");}catch{throw Error("npm audit "+scope+" returned no valid JSON");}
 if(report.error||!report.metadata?.vulnerabilities) throw Error("npm audit "+scope+" failed to retrieve advisory data");
 fs.writeFileSync("audit-output/npm-audit-"+scope+".json",JSON.stringify(report,null,2)+"\n");
 const vulns=Object.entries(report.vulnerabilities||{}).map(([name,v])=>({
   name,severity:v.severity,direct:v.isDirect,range:v.range,fix:v.fixAvailable,
   advisoryIds:v.via.filter(x=>typeof x==="object").map(x=>x.source)
 }));
 console.log(JSON.stringify({scope,counts:report.metadata.vulnerabilities,vulnerabilities:vulns},null,2));
}
