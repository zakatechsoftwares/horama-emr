// A second copy of the Cloud API (another application instance) on the same disposable database.
// Serves /auth and the live socket; prints its port.
const path=require("node:path"),http=require("node:http");
Object.assign(process.env,{TS_NODE_PROJECT:path.resolve(__dirname,"../../../packages/emr-backend/tsconfig.json"),CLOUD_TENANT_MODE:"on",CLOUD_SUBSCRIPTION_MODE:"off"});
require("ts-node/register/transpile-only");
const root="../../../packages/emr-backend/src/";
const express=require("express"),{WebSocketServer}=require("ws");
const {tenantMiddleware}=require(root+"lib/tenant"),{wsManager}=require(root+"lib/wsManager");
const app=express();app.use(express.json(),tenantMiddleware);
app.use("/auth",require(root+"controllers/authController").default);
const server=http.createServer(app);
wsManager.init(new WebSocketServer({server,path:"/ws"}));
server.listen(0,"127.0.0.1",()=>process.stdout.write(server.address().port+"\n"));
