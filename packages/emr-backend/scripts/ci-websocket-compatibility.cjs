// Local, synthetic WebSocket and Socket.IO transport contracts.
const assert = require("node:assert/strict");
const {once} = require("node:events");
const {WebSocket,WebSocketServer} = require("ws");
const {Server} = require("socket.io");
const {io} = require("socket.io-client");
const {createServer}=require("node:http");
async function main(){
  const wss=new WebSocketServer({host:"127.0.0.1",port:0});
  await once(wss,"listening");
  let client;
  try {
    wss.on("connection",s=>s.on("message",m=>s.send(m)));
    client=new WebSocket("ws://127.0.0.1:"+wss.address().port);
    await once(client,"open");
    client.send("synthetic");
    assert.equal((await once(client,"message"))[0].toString(),"synthetic");
  } finally {if(client)client.terminate();await new Promise(r=>wss.close(r));}
  const server=createServer();
  const socketServer=new Server(server);
  socketServer.on("connection",s=>s.on("synthetic",(value,ack)=>ack(value)));
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const sock=io("http://127.0.0.1:"+server.address().port,{transports:["websocket"],reconnection:false,timeout:5000});
  try {
    await new Promise((resolve,reject)=>{sock.once("connect",resolve);sock.once("connect_error",reject);});
    assert.equal(await sock.timeout(5000).emitWithAck("synthetic","ok"),"ok");
  }finally{sock.disconnect();await new Promise(r=>socketServer.close(r));}
  console.log("[compat] PASS native WebSocket and Socket.IO local transport");
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
