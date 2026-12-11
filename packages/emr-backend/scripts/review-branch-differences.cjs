// Read-only branch review. Run in a full Git checkout; no deploy or DB access.
const {execFileSync}=require("node:child_process");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const dir="audit-output";
fs.mkdirSync(dir,{recursive:true});
const git=(...args)=>execFileSync("git",args,{encoding:"utf8",maxBuffer:64*1024*1024});
const branches=["main","sample","client-horama","client-al-ameen","client-al-barka","ccr-e5e7acdc-vptrpn","claude/github-actions-setup-ut9e48"];
const head=git("rev-parse","HEAD").trim();
const allowed=/\.(ts|tsx|js|jsx|css|prisma|json|sql|md|cjs)$/;
function colorOnly(a,b){
 const normalize=s=>s.replace(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[\d.]+\s*)?\)/gi,"COLOR").replace(/#[0-9a-f]{3,8}\b/gi,"HEXCOLOR");
 return a!==b&&normalize(a)===normalize(b);
}
const summary={head,branches:[]};
for(const branch of branches){
 const sha=git("rev-parse","refs/remotes/origin/"+branch).trim();
 const base=git("merge-base",head,sha).trim();
 const report={branch,sha,mergeBase:base,themeOnly:[],unique:[],olderOrIntegrationChanged:[],equivalentEdits:[],requiresReview:[],integrationOnly:[]};
 const rows=git("diff","--no-renames","--name-status",head,sha,"--","packages").trim().split("\n").filter(Boolean);
 for(const row of rows){
   const [status,path]=row.split("\t");
   if(status==="A"){report.unique.push(path);continue;}
   if(status==="D"){report.integrationOnly.push(path);continue;}
   if(status!=="M"||!allowed.test(path)){report.requiresReview.push({path,reason:"binary or non-text modification"});continue;}
   const a=git("show",head+":"+path),b=git("show",sha+":"+path);
   if(colorOnly(a,b)){report.themeOnly.push(path);continue;}
   let ancestor;
   try{ancestor=git("show",base+":"+path);}catch{ancestor=null;}
   if(ancestor===b){report.olderOrIntegrationChanged.push(path);continue;}
   const lines=new Set(a.split("\n"));
   const only=b.split("\n").filter(x=>x.trim()&&!lines.has(x));
   if(only.length===0){report.equivalentEdits.push(path);continue;}
   report.requiresReview.push({path,reason:"branch-specific text; examine diff and semantics",branchOnlyNonblankLineCount:only.length});
 }
 const name=branch.replace(/\//g,"_");
 fs.writeFileSync(dir+"/"+name+".json",JSON.stringify(report,null,2)+"\n");
 // Exact diffs for modified text only, in private repository artifacts; no env files, database or runtime values.
 const files=report.requiresReview.map(x=>x.path).filter(x=>allowed.test(x));
 if(files.length)fs.writeFileSync(dir+"/"+name+".diff",git("diff","--no-ext-diff","--no-renames","--unified=3",head,sha,"--",...files));
 summary.branches.push({branch,sha,themeOnly:report.themeOnly.length,unique:report.unique.length,olderOrIntegrationChanged:report.olderOrIntegrationChanged.length,equivalentEdits:report.equivalentEdits.length,requiresReview:report.requiresReview.length,integrationOnly:report.integrationOnly.length});
}
assert.equal(summary.branches.length,7);
fs.writeFileSync(dir+"/review-summary.json",JSON.stringify(summary,null,2)+"\n");
console.log(JSON.stringify(summary,null,2));
console.log("[branch-review] PASS inventory generated; semantic review remains required");
