// First-install only. Explicitly target a NEW logical staging database, never existing Enterprise data.
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process"),{randomBytes,generateKeyPairSync}=require("node:crypto");
const root=path.resolve(__dirname,"../.."),manifest=require("../staging-migrations.json"),dbName="zakatech_cloud_staging",origin="https://zakatech-hms.up.railway.app";
function fail(msg){throw Error(msg);}
function main(){
 const args=process.argv.slice(2),apply=args.includes("--apply"),check=args.includes("--check");
 if(apply===check||args.length!==1)fail("Use --check or --apply");
 const u=new URL(process.env.CLOUD_STAGING_ADMIN_URL||"");
 const ci=process.env.GITHUB_ACTIONS==="true"&&process.env.CLOUD_DISPOSABLE_CI==="true";
 if(!["postgres:","postgresql:"].includes(u.protocol)||u.pathname!=="/"+dbName||!u.username||!u.password||u.hostname!==process.env.CLOUD_STAGING_EXPECTED_HOST)fail("Dedicated database name and exact expected staging host required");
 if(ci&&(u.hostname!=="127.0.0.1"||u.port!=="5432"||u.username!=="ci"))fail("Invalid disposable CI target");
 if(!ci&&(["localhost","127.0.0.1"].includes(u.hostname)||u.hostname.endsWith(".railway.internal")))fail("Run against the explicitly reviewed staging PostgreSQL public proxy from a trusted workstation");
 const runtimeHost=process.env.CLOUD_STAGING_PRIVATE_HOST||"";
 if(!ci&&!/^[a-z0-9-]+\.railway\.internal$/.test(runtimeHost))fail("Exact Railway private database hostname required");
 const output=path.resolve(process.env.CLOUD_STAGING_CONFIG_FILE||"");
 if(!process.env.CLOUD_STAGING_CONFIG_FILE||output===root||output.startsWith(root+path.sep))fail("Choose a private configuration output file OUTSIDE the repository");
 if(apply&&fs.existsSync(output))fail("Refusing to overwrite configuration file");
 // Do not expose credentials in command line arguments, logs, or CI artifacts.
 const env={...process.env,PGHOST:u.hostname,PGPORT:u.port||"5432",PGDATABASE:dbName,PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),PGSSLMODE:ci?"disable":"require",PGCONNECT_TIMEOUT:"10",PGOPTIONS:"-c statement_timeout=120000 -c lock_timeout=5000"};
 delete env.CLOUD_STAGING_ADMIN_URL;
 delete env.PGSERVICE;delete env.PGSERVICEFILE;delete env.PGHOSTADDR;
 function psql(args=[],input="",extra={}){const r=spawnSync("psql",["-X","-w","-v","ON_ERROR_STOP=1","-qAt",...args],{cwd:root,env:{...env,...extra},input,encoding:"utf8",maxBuffer:4*1024*1024});if(r.error||r.status!==0)fail("PostgreSQL step failed; no automatic retries or destructive cleanup. Inspect target using a trusted SQL client. "+(args[0]==="-f"?args[1]:"Preflight or setup"));return r.stdout.trim();}
 const guard=psql([], "SELECT CASE WHEN current_database()='zakatech_cloud_staging' AND current_setting('server_version_num')::int>=180000 AND current_setting('server_version_num')::int<190000 AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper) AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','information_schema','pg_catalog') AND nspname NOT LIKE 'pg_%') AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE starts_with(rolname,'zak_cloud_') OR starts_with(rolname,'zak_staging_')) THEN 'EMPTY_CLOUD_TARGET' ELSE 'REFUSED' END;");
 if(guard!=="EMPTY_CLOUD_TARGET")fail("Target is not a fresh PostgreSQL 18 logical database or Cloud role names already exist in this cluster");
 console.log("Verified dedicated empty Cloud staging database; no Enterprise schema will be modified.");
 if(check)return;
 if(process.env.CLOUD_STAGING_CONFIRM!=="INITIALIZE_EMPTY_CLOUD_STAGING")fail("Explicit first-install confirmation required");
 const gen=spawnSync(process.execPath,["cloud/scripts/generate-tenant-schema.cjs"],{cwd:root,stdio:"inherit"});if(gen.status!==0)fail("Candidate schema generation failed");
 for(const file of manifest){if(!/^(cloud\/sql\/[0-9a-z_]+\.sql|audit-output\/cloud-emr-candidate\.sql)$/.test(file))fail("Invalid migration manifest");psql(["-f",file]);console.log("Installed "+file);}
 const random=()=>randomBytes(48).toString("hex"),auth=random(),runtime=random(),provision=random();
 const roleSql=[
 "\\getenv auth_password ZAK_AUTH_PASSWORD","\\getenv runtime_password ZAK_RUNTIME_PASSWORD","\\getenv provision_password ZAK_PROVISION_PASSWORD",
 "BEGIN;",
 "CREATE ROLE zak_staging_auth LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION IN ROLE zak_cloud_auth PASSWORD :'auth_password';",
 "CREATE ROLE zak_staging_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION IN ROLE zak_cloud_runtime PASSWORD :'runtime_password';",
 "CREATE ROLE zak_staging_provision LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION IN ROLE zak_cloud_provision PASSWORD :'provision_password';",
 "REVOKE CONNECT,TEMPORARY ON DATABASE zakatech_cloud_staging FROM PUBLIC;",
 "GRANT CONNECT ON DATABASE zakatech_cloud_staging TO zak_staging_auth,zak_staging_runtime,zak_staging_provision;",
 "INSERT INTO cloud_core.auth_issuers(issuer) VALUES ('https://zakatech-hms.up.railway.app');",
 "COMMIT;"
 ].join("\n")+"\n";
 psql([],roleSql,{ZAK_AUTH_PASSWORD:auth,ZAK_RUNTIME_PASSWORD:runtime,ZAK_PROVISION_PASSWORD:provision});
 const verified=psql([], "SELECT CASE WHEN (SELECT count(*) FROM cloud_core.hospitals)=0 AND (SELECT count(*) FROM cloud_emr.patients)=0 AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('zak_staging_auth','zak_staging_runtime','zak_staging_provision') AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)) AND NOT has_table_privilege('zak_staging_runtime','cloud_core.staff_login_credentials','SELECT') AND NOT has_table_privilege('zak_staging_auth','cloud_emr.patients','SELECT') THEN 'EMPTY_AND_RESTRICTED' ELSE 'REFUSED' END;");
 if(verified!=="EMPTY_AND_RESTRICTED")fail("Post-install verification failed; do not deploy");
 const makeUrl=(role,password,internal)=>{const x=new URL("postgresql://"+role+":"+password+"@"+(internal?(ci?"127.0.0.1":runtimeHost):u.hostname)+":"+(internal?"5432":u.port||"5432")+"/"+dbName);x.searchParams.set("connection_limit","3");x.searchParams.set("sslmode",ci?"disable":internal?"prefer":"require");return x.href;};
 const key=generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({type:"pkcs8",format:"pem"});
 const config={frontend:{CLOUD_AUTH_DATABASE_URL:makeUrl("zak_staging_auth",auth,true),CLOUD_RUNTIME_DATABASE_URL:makeUrl("zak_staging_runtime",runtime,true),CLOUD_TENANT_SECRET:random(),CLOUD_OPERATOR_SECRET:random(),CLOUD_BRIDGE_ISSUER:origin,CLOUD_BRIDGE_PRIVATE_KEY:key.replaceAll("\n","\\n"),CLOUD_BRIDGE_KEY_ID:"staging-"+randomBytes(8).toString("hex"),NEXTAUTH_SECRET:random(),NEXTAUTH_URL:origin},offlineProvisioning:{CLOUD_PROVISION_DATABASE_URL:makeUrl("zak_staging_provision",provision,false)}};
 fs.writeFileSync(output,JSON.stringify(config,null,2)+"\n",{mode:0o600,flag:"wx"});
 console.log("Cloud schema installed without fixtures; restricted credentials saved to private file. Do not commit or share this file. No hospital or Google identity is enrolled.");
}
try{main();}catch(e){console.error(e.message);process.exitCode=1;}
