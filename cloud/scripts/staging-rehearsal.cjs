// 082: disposable CI staging rehearsal only. No external deployment or live provider credentials.
const {spawn}=require("node:child_process"),{randomBytes,generateKeyPairSync}=require("node:crypto"),path=require("node:path");
function requireDisposable(env){
 if(env.GITHUB_ACTIONS!=="true"||env.CLOUD_DISPOSABLE_CI!=="true")throw Error("Disposable GitHub Actions staging rehearsal only");
 for(const [key,user] of [["CLOUD_CI_RUNTIME_URL","zak_ci_runtime"],["CLOUD_CI_AUTH_URL","zak_ci_auth"]]){
  const u=new URL(env[key]||"");
  if(u.protocol!=="postgresql:"||u.hostname!=="127.0.0.1"||u.port!=="5432"||u.pathname!=="/zakatech_cloud_ci"||u.username!==user)throw Error("Unexpected rehearsal database");
 }
}
function startRehearsal(env=process.env){
 requireDisposable(env);
 const root=path.resolve(__dirname,"../auth-web"),secret=()=>randomBytes(48).toString("hex");
 const keys=generateKeyPairSync("rsa",{modulusLength:2048}),tenantSecret=secret(),nextAuthSecret=secret(),origin="https://staging.example.invalid";
 const config={...env,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",NEXTAUTH_URL:origin,NEXTAUTH_SECRET:nextAuthSecret,CLOUD_AUTH_DATABASE_URL:env.CLOUD_CI_AUTH_URL,CLOUD_RUNTIME_DATABASE_URL:env.CLOUD_CI_RUNTIME_URL,CLOUD_TENANT_SECRET:tenantSecret,CLOUD_OPERATOR_SECRET:secret(),CLOUD_BRIDGE_ISSUER:"https://nextauth.example.invalid",CLOUD_BRIDGE_PRIVATE_KEY:keys.privateKey.export({type:"pkcs8",format:"pem"}),CLOUD_BRIDGE_KEY_ID:"synthetic-staging-only",GOOGLE_CLIENT_ID:"synthetic-rehearsal-client",GOOGLE_CLIENT_SECRET:"synthetic-rehearsal-secret"};
 const child=spawn(process.execPath,[path.join(root,"node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port","43179"],{cwd:root,env:config,stdio:["ignore","inherit","inherit"]});
 return {child,tenantSecret,nextAuthSecret,origin,url:"http://127.0.0.1:43179"};
}
module.exports={requireDisposable,startRehearsal};
