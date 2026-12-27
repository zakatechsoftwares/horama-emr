const QR=require('qrcode');
const assert=require('node:assert/strict');

// Encode locally, with four white modules on each side. Two rows per terminal cell.
function render(id,seed){
 assert(['pilot-admin','pilot-owner'].includes(id)&&/^[A-Z2-7]{32}$/.test(seed));
 const uri='otpauth://totp/Zakatech:'+id+'?secret='+seed+'&issuer=Zakatech';
 const grid=QR.create(uri,{errorCorrectionLevel:'M'}).modules;
 const black=(y,x)=>y>=0&&x>=0&&y<grid.size&&x<grid.size&&grid.get(y,x);
 const lines=[];
 for(let y=-4;y<grid.size+4;y+=2){
   let line='';
   for(let x=-4;x<grid.size+4;x++)line+=' ▀▄█'[(black(y,x)?1:0)+(black(y+1,x)?2:0)];
   lines.push('\x1b[30;107m'+line+'\x1b[0m');
 }
 return {lines,width:grid.size+8};
}
async function display(message){
 const input=process.stdin,out=process.stdout;
 assert(input.isTTY&&out.isTTY);
 const clear=()=>out.write('\x1b[0m\x1b[2J\x1b[H\x1b[?1049l');
 const stop=()=>{clear();process.exit(1);};
 process.once('SIGINT',stop);
 try{
   out.write('\x1b[?1049h\x1b[2J\x1b[H'+message+'\nEnter to hide (90s timeout)');
   return await new Promise(resolve=>{
     const timer=setTimeout(()=>{input.off('data',done);resolve(false);},90000);
     function done(){clearTimeout(timer);resolve(true);}
     input.once('data',done);input.resume();
   });
 }finally{input.pause();process.off('SIGINT',stop);clear();}
}
async function scan(id,seed){
 const {lines,width}=render(id,seed);
 if(process.stdout.columns<=width||process.stdout.rows<lines.length+2){
   console.log('Zoom out to at least '+(width+1)+' columns and '+(lines.length+2)+' rows, then run pair again.');
   return;
 }
 await display([id+' - Scan in Google Authenticator',...lines].join('\n'));
}
module.exports={render,display,scan};
