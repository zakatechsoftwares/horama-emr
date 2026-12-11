// Isolated read-only dashboard candidate. Never mount on tenant/legacy application.
const express=require("express"),path=require("node:path");
const {createProvisioning}=require("./provisioning.cjs"),{CloudError}=require("./tenant-context.cjs");
function createPlatformDashboard(db,options){
 const api=createProvisioning(db,options),app=express();
 app.disable("x-powered-by");
 app.use((req,res,next)=>{res.set({"Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});next();});
 app.get("/",(req,res)=>res.sendFile(path.join(__dirname,"../platform-dashboard/index.html")));
 app.get("/dashboard.js",(req,res)=>res.sendFile(path.join(__dirname,"../platform-dashboard/dashboard.js")));
 app.get("/dashboard.css",(req,res)=>res.sendFile(path.join(__dirname,"../platform-dashboard/dashboard.css")));
 function route(handler){return async(req,res)=>{try{res.json(await handler(req));}catch(e){res.status(e instanceof CloudError?e.status:500).json({error:e instanceof CloudError?e.message:"Dashboard request failed"});}};}
 app.get("/api/hospitals",route(req=>api.overview(req.headers.authorization,req.query.after??null,50)));
 app.get("/api/metrics",route(req=>api.metrics(req.headers.authorization)));
 return app;
}
module.exports={createPlatformDashboard};
