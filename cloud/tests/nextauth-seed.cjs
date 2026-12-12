// CI-only generation of a synthetic scrypt credential, emitted as SQL via pipe to disposable psql.
const {passwordHash}=require("../server/nextauth-bridge.cjs");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.CLOUD_DISPOSABLE_CI!=="true")throw Error("Disposable CI only");
passwordHash("Fictional-only-password-178").then(hash=>console.log("INSERT INTO cloud_core.staff_login_credentials(hospital_id,login_name,identity_id,issuer,subject,password_hash) SELECT id,'synthetic-178','20000000-0000-4000-8000-000000000178','https://nextauth.example.invalid','staff:synthetic-178','"+hash+"' FROM cloud_core.hospitals WHERE slug='fictional-hardening-76';")).catch(e=>{console.error(e);process.exitCode=1;});
