"use client";
// Partograph view of recorded labour observations. Display aid only; labour alerts are evaluated separately (LCG tasks).
const W=760,PAD=48;
function hoursFrom(start,t){return (new Date(t)-new Date(start))/3600000;}
export function Partograph({record,observations}){
 const start=record?.activeLabourDiagnosisTime||observations?.[0]?.observationTime;
 if(!start||!observations?.length)return <p className="muted">No observations recorded yet.</p>;
 const pts=observations.map(o=>({h:hoursFrom(start,o.observationTime),...o})).filter(o=>o.h>-1).sort((a,b)=>a.h-b.h);
 const maxH=Math.max(12,Math.ceil(Math.max(...pts.map(p=>p.h))+1));
 const x=h=>PAD+(Math.max(0,h)/maxH)*(W-PAD-16);
 const cervix=pts.filter(p=>p.cervicalDilatationCm!=null).map(p=>({h:p.h,v:Number(p.cervicalDilatationCm),d:p.fetalDescent!=null?Number(p.fetalDescent):null}));
 const fhr=pts.filter(p=>p.fhrBaseline!=null).map(p=>({h:p.h,v:Number(p.fhrBaseline)}));
 const mat=pts.filter(p=>p.pulseBpm!=null||p.systolicBp!=null);
 const con=pts.filter(p=>p.contractionsPer10Min!=null);
 // Alert line: from the first dilatation of 4 cm or more, rising 1 cm per hour to 10 cm. Action line: 4 hours to the right.
 const first=cervix.find(c=>c.v>=4);
 const yC=v=>230-(v/10)*190,yF=v=>130-((v-80)/120)*110,yM=v=>130-((v-40)/160)*110;
 const ticks=Array.from({length:maxH+1},(_,i)=>i);
 const line=(arr,fx,fy)=>arr.map((p,i)=>(i?"L":"M")+fx(p.h).toFixed(1)+" "+fy(p.v).toFixed(1)).join(" ");
 const grid=(top,bottom)=>ticks.map(t=><line key={t} x1={x(t)} x2={x(t)} y1={top} y2={bottom} stroke="#e2e8ee"/>);
 const axis=y=>ticks.map(t=><text key={t} x={x(t)} y={y} fontSize="10" textAnchor="middle" fill="#526e80">{t}</text>);
 return <div className="scroll chart-paper"><svg viewBox={`0 0 ${W} 640`} width="100%" role="img" aria-label="Partograph of recorded observations" style={{minWidth:560,fontFamily:"inherit"}}>
  <text x={PAD} y={14} fontSize="12" fontWeight="600" fill="#173248">Fetal heart rate (beats/min)</text>
  <g transform="translate(0,0)">{grid(20,130)}{[100,120,140,160,180].map(v=><g key={v}><line x1={PAD} x2={W-16} y1={yF(v)} y2={yF(v)} stroke={v===120||v===160?"#f0c9a0":"#eef2f5"}/><text x={PAD-6} y={yF(v)+3} fontSize="10" textAnchor="end" fill="#526e80">{v}</text></g>)}
   {fhr.length>1&&<path d={line(fhr,x,yF)} fill="none" stroke="#17646b" strokeWidth="2"/>}{fhr.map((p,i)=><circle key={i} cx={x(p.h)} cy={yF(p.v)} r="3" fill="#17646b"/>)}</g>
  <g transform="translate(0,140)"><text x={PAD} y={14} fontSize="12" fontWeight="600" fill="#173248">Cervix (cm) ✕ · descent (fifths palpable) ○</text>
   {grid(40,230)}{[0,2,4,6,8,10].map(v=><g key={v}><line x1={PAD} x2={W-16} y1={yC(v)} y2={yC(v)} stroke="#eef2f5"/><text x={PAD-6} y={yC(v)+3} fontSize="10" textAnchor="end" fill="#526e80">{v}</text></g>)}
   {first&&<><line x1={x(first.h)} y1={yC(first.v)} x2={x(first.h+(10-first.v))} y2={yC(10)} stroke="#b88632" strokeWidth="1.5"/><text x={x(first.h+(10-first.v))+4} y={yC(10)+4} fontSize="10" fill="#b88632">Alert</text>
    <line x1={x(first.h+4)} y1={yC(first.v)} x2={x(first.h+4+(10-first.v))} y2={yC(10)} stroke="#b4342d" strokeWidth="1.5" strokeDasharray="5 4"/><text x={x(first.h+4+(10-first.v))+4} y={yC(10)+14} fontSize="10" fill="#b4342d">Action</text></>}
   {cervix.length>1&&<path d={line(cervix,x,yC)} fill="none" stroke="#173248" strokeWidth="1.5"/>}
   {cervix.map((p,i)=><g key={i}><text x={x(p.h)} y={yC(p.v)+4} fontSize="13" textAnchor="middle" fill="#173248">✕</text>{p.d!=null&&<circle cx={x(p.h)} cy={yC(Math.min(10,p.d*2))} r="4" fill="none" stroke="#7a4ea8" strokeWidth="1.5"/>}</g>)}
   {axis(248)}</g>
  <g transform="translate(0,400)"><text x={PAD} y={14} fontSize="12" fontWeight="600" fill="#173248">Contractions per 10 min</text>{grid(20,80)}
   {con.map((p,i)=><rect key={i} x={x(p.h)-6} y={80-Math.min(5,Number(p.contractionsPer10Min))*12} width="12" height={Math.min(5,Number(p.contractionsPer10Min))*12} fill={Number(p.contractionDurationSec)>=40?"#17646b":Number(p.contractionDurationSec)>=20?"#7fb2b6":"#cfe2e4"}/>)}
   {[1,3,5].map(v=><text key={v} x={PAD-6} y={80-v*12+3} fontSize="10" textAnchor="end" fill="#526e80">{v}</text>)}</g>
  <g transform="translate(0,500)"><text x={PAD} y={14} fontSize="12" fontWeight="600" fill="#173248">Maternal pulse ● · blood pressure ↕</text>{grid(20,130)}
   {[60,100,140,180].map(v=><g key={v}><line x1={PAD} x2={W-16} y1={yM(v)} y2={yM(v)} stroke="#eef2f5"/><text x={PAD-6} y={yM(v)+3} fontSize="10" textAnchor="end" fill="#526e80">{v}</text></g>)}
   {mat.map((p,i)=><g key={i}>{p.systolicBp!=null&&p.diastolicBp!=null&&<line x1={x(p.h)} x2={x(p.h)} y1={yM(Number(p.systolicBp))} y2={yM(Number(p.diastolicBp))} stroke="#b4342d" strokeWidth="2"/>}{p.pulseBpm!=null&&<circle cx={x(p.h)} cy={yM(Number(p.pulseBpm))} r="3" fill="#173248"/>}</g>)}
   {axis(145)}<text x={W/2} y={160} fontSize="11" textAnchor="middle" fill="#526e80">Hours since active labour diagnosed</text></g>
 </svg><p className="muted">Plotted from recorded observations. Alert and action lines follow the classic WHO partograph (from the first dilatation of 4 cm or more). Use the labour care guide tasks for alert evaluation and review.</p></div>;
}
