// Staging only: does Railway's edge replace a client-supplied X-Real-IP before it reaches the operator?
// Sends 41 deliberately invalid sign-up forms (no email is sent for invalid forms) to the public /apply
// page, each claiming a different X-Real-IP. The operator allows 40 POSTs per source address per 10 minutes.
// If request 41 is refused (429), the edge overwrote the header: limits use the real address.
// If all 41 pass (400), a client could choose its own address and dodge per-address limits.
// Afterwards this job's real address is limited for 10 minutes; nothing else is affected.
const ORIGIN="https://cloud-operator-staging.up.railway.app";
module.exports=async function proxyCheck(){
 const statuses=[];
 for(let i=1;i<=41;i++){
  const fake="203.0.113."+i; // documentation range, not a real client
  const r=await fetch(ORIGIN+"/apply",{method:"POST",redirect:"manual",signal:AbortSignal.timeout(15000),
   headers:{"Content-Type":"application/x-www-form-urlencoded",Origin:ORIGIN,"X-Real-IP":fake,"X-Forwarded-For":fake},
   body:"name=x"}); // invalid on purpose: fails validation before any email
  statuses.push(r.status);await r.arrayBuffer();
 }
 const counts=statuses.reduce((m,s)=>(m[s]=(m[s]||0)+1,m),{});
 console.log("Proxy check: statuses "+JSON.stringify(counts)+"; request 41 → "+statuses[40]);
 console.log(statuses[40]===429?"PASS proxy check: Railway replaces client-supplied X-Real-IP (limits use the real address)":
  "REVIEW proxy check: request 41 was not limited — client-supplied X-Real-IP may be trusted");
};
