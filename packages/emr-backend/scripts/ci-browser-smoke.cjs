// Browser tests only in an ephemeral CI database with fictional users.
const assert=require("node:assert/strict");
const {PrismaClient}=require("@prisma/client");
const bcrypt=require("bcryptjs");
const {randomBytes,randomUUID}=require("node:crypto");
const {spawn}=require("node:child_process");
const {resolve}=require("node:path");
const url=new URL(process.env.DATABASE_URL||"");
if(process.env.GITHUB_ACTIONS!=="true"||process.env.EMR_DISPOSABLE_CI!=="true"||process.env.STAGING_MODE!=="true"||process.env.DEPLOYMENT_MODE!=="SINGLE_TENANT"||url.hostname!=="127.0.0.1"||url.port!=="5432"||url.pathname!=="/emr_ci"||url.searchParams.get("schema")!=="public")throw Error("Disposable CI only");
const {chromium}=require(resolve(process.env.BROWSER_TOOLS_DIR,"node_modules/playwright"));
const db=new PrismaClient();
const base="http://localhost:3000";
const children=[];
let browser;
async function waitHttp(url){
 for(let i=0;i<100;i++){try{const r=await fetch(url,{signal:AbortSignal.timeout(2000)});if(r.ok)return;}catch{}await new Promise(r=>setTimeout(r,500));}
 throw Error("Service not ready: "+url);
}
async function start(){
 const root=resolve(__dirname,"../../..");
 children.push(spawn(process.execPath,["dist/index.js"],{cwd:resolve(root,"packages/emr-backend"),env:{...process.env,PORT:"4001",CORS_ORIGIN:base,JWT_SECRET:randomBytes(48).toString("hex"),JWT_REFRESH_SECRET:randomBytes(48).toString("hex")},stdio:["ignore","inherit","inherit"]}));
 children.push(spawn(process.execPath,[resolve(root,"node_modules/next/dist/bin/next"),"start","-H","127.0.0.1","-p","3000"],{cwd:resolve(root,"packages/emr-web"),env:{...process.env,PORT:"3000"},stdio:["ignore","inherit","inherit"]}));
 await Promise.all([waitHttp("http://127.0.0.1:4001/health"),waitHttp(base+"/login")]);
}
async function createUser(role){
 const id=randomUUID(),password=randomBytes(24).toString("hex"),email="browser-"+role.toLowerCase()+"-"+id+"@example.invalid";
 await db.user.create({data:{firstName:"Synthetic",lastName:"Browser",email,staffId:"BROWSER-"+role+"-"+id,role,passwordHash:await bcrypt.hash(password,10)}});
 return {email,password};
}
async function fresh(){
 const context=await browser.newContext({hasTouch:true,viewport:{width:1280,height:900}});
 // No requests to real outside services (fonts, third-party APIs, etc.).
 await context.route("**/*",route=>{const u=new URL(route.request().url());return ["localhost","127.0.0.1"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?route.continue():route.abort();});
 return context;
}
async function signIn(page,user,path){
 await page.goto(base+"/login");
 await page.getByRole("heading",{name:"Zakatech CI Hospital",exact:true}).waitFor({timeout:15000});
 await page.getByText("Zakatech EMR Enterprise · Complete Hospital Management System",{exact:true}).waitFor({timeout:15000});
 await page.getByLabel("Email Address").fill(user.email);
 await page.getByLabel("Password",{exact:true}).fill(user.password);
 await page.getByRole("button",{name:"Sign In",exact:true}).click();
 await page.waitForURL(base+path,{timeout:20000});
 await page.getByRole("button",{name:/Sign Out/}).waitFor({timeout:15000});
}
async function openMenu(page){
 const aside=page.locator("aside.sidebar");
 if(!(await aside.evaluate(e=>e.classList.contains("open")))){
  await page.getByRole("button",{name:"Navigation menu",exact:true}).click();
 }
 await page.locator("aside.sidebar.open").waitFor();
}
async function deny(page,path){
 await page.goto(base+path);
 await page.getByText("This module is unavailable or you do not have permission to access it.",{exact:true}).waitFor({timeout:15000});
}
async function main(){
 await start();
 browser=await chromium.launch({headless:true});
 let ctx=await fresh();
 let page=await ctx.newPage();
 await page.goto(base+"/admin/implants");
 await page.waitForURL(base+"/login",{timeout:20000});
 console.log("[browser] PASS anonymous dashboard redirect");
 await ctx.close();
 for(const [role,path,link] of [["RECEPTIONIST","/reception","Register Patient"],["DOCTOR","/doctor","My Queue"],["NURSE","/nurse","Labour Ward"],["CASHIER","/cashier","Payments"],["PHARMACIST","/pharmacy","Stock Management"],["LAB_SCIENTIST","/laboratory","Test Queue"],["PHYSIOTHERAPIST","/physiotherapist","Sessions"],["ADMIN","/admin",null]]){
  const user=await createUser(role);
  ctx=await fresh();page=await ctx.newPage();
  try{
   await signIn(page,user,path);
   await openMenu(page);
   if(link)await page.getByRole("link",{name:new RegExp(link)}).first().waitFor({timeout:15000});
   if(role==="RECEPTIONIST"||role==="CASHIER"){await deny(page,"/admin/implants");await deny(page,"/physiotherapist");}
   if(role==="ADMIN"){
    await page.goto(base+"/admin/implants");
    await page.getByRole("heading",{name:/Implant Catalog/}).waitFor({timeout:15000});
   }
   if(role==="PHYSIOTHERAPIST"){
    await page.goto(base+"/physiotherapist/sessions");
    await page.waitForURL(base+"/physiotherapist/sessions");
    await page.getByRole("button",{name:/Sign Out/}).waitFor({timeout:15000});
   }
   await page.goto(base+path);
   await page.getByRole("button",{name:"Navigation menu",exact:true}).waitFor();
   await openMenu(page);
   await page.getByRole("button",{name:/Sign Out/}).click();
   await page.waitForURL(base+"/login",{timeout:15000});
   const cookies=await ctx.cookies();
   assert.ok(!cookies.some(c=>["emr_access_token","emr_refresh_token"].includes(c.name)),"Session cookies not cleared");
   console.log("[browser] PASS "+role+" login, navigation and sign out");
  }finally{await ctx.close();}
 }
 console.log("[browser] PASS 8 staff roles and specialist route access restrictions");
}
main().catch(e=>{console.error("[browser] FAIL:",e.message);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();for(const p of children)p.kill("SIGTERM");await db.$disconnect();});
