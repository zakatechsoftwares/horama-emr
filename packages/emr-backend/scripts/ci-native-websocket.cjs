const assert=require("node:assert/strict");
const {once}=require("node:events");
const {WebSocket,WebSocketServer}=require("ws");
async function main(){
 const server=new WebSocketServer({host:"127.0.0.1",port:0});
 await once(server,"listening");
 let client;
 try{
  server.on("connection",s=>s.on("message",m=>s.send(m)));
  client=new WebSocket("ws://127.0.0.1:"+server.address().port);
  await once(client,"open");
  const message=once(client,"message");
  client.send("synthetic");
  assert.equal((await message)[0].toString(),"synthetic");
  console.log("[compat] PASS native WebSocket round trip");
 }finally{if(client)client.terminate();await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
