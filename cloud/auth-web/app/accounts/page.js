"use client";
import {useEffect,useState} from "react";
import {useStaff,useModule,Shell,when,naira} from "../../lib/staff-shell.js";
const lc=s=>String(s||"").replaceAll("_"," ").toLowerCase();
const thisMonth=()=>new Date().toISOString().slice(0,7);
const CATS=["Salaries and allowances","Drugs and consumables","Utilities","Diesel and power","Maintenance and repairs","Rent","Equipment","Laboratory reagents","Transport","Professional fees","Other"];
export default function Accounts(){
 const [staff,error,setError]=useStaff(null);
 const [call,busy]=useModule(staff,"money.call");
 const fin=["ADMIN","PROPRIETOR","ACCOUNTANT"].includes(staff?.staffRole);
 const [tab,setTab]=useState("payroll"),[month,setMonth]=useState(thisMonth()),[pay,setPay]=useState(null),[exp,setExp]=useState(null),[slips,setSlips]=useState(null),[edit,setEdit]=useState(null),[msg,setMsg]=useState("");
 async function load(m=month){setError("");try{if(fin){setPay(await call("payroll.month",{monthYear:m}));setExp(await call("expenses.month",{monthYear:m}));}setSlips(await call("payslips"));}catch(e){setError(e.message);}}
 useEffect(()=>{if(staff){const requested=new URLSearchParams(location.search).get("section");setTab(fin?(requested==="expenses"?"expenses":"payroll"):"slips");load();}},[staff]);
 async function write(task,data,text){if(text&&!window.confirm(text))return false;setError("");setMsg("");try{await call(task,data,true);setMsg("Saved.");setEdit(null);await load();return true;}catch(e){setError(e.message);return false;}}
 const line=sid=>pay?.lines.find(l=>l.staffId===sid);
 const tabs=[...(fin?[["payroll","Payroll"],["expenses","Expenses"]]:[]),["slips","My payslips"]];
 return <Shell title={tab==="expenses"?"Expenses":tab==="payroll"?"Payroll":"My payslips"} staff={staff} navSection={tab}>
  <section className="panel no-print"><nav className="actions">{tabs.map(([k,l])=><button key={k} className={tab===k?"":"secondary"} onClick={()=>setTab(k)}>{l}</button>)}</nav>
   {fin&&tab!=="slips"&&<div className="actions" style={{marginTop:10}}><label style={{margin:0}}>Month<input type="month" value={month} onChange={e=>{setMonth(e.target.value);load(e.target.value);}}/></label><button className="secondary" onClick={()=>window.print()}>Print</button></div>}
   <p className="muted">{fin?"Accountants prepare payroll and record expenses; an administrator or proprietor approves before payment is recorded. No bank transfer is made from here.":"Your approved payslips."} Staging only — fictional amounts.</p></section>
  {error&&<p role="alert" className="panel">{error}</p>}{msg&&<p role="status" className="panel no-print">{msg}</p>}
  {tab==="payroll"&&pay&&<section className="panel"><h2>Payroll · {pay.monthYear}</h2>
   <div className="grid"><div className="metric"><span>Gross</span><strong>{naira(pay.totals.gross)}</strong></div><div className="metric"><span>Net pay</span><strong>{naira(pay.totals.net)}</strong></div><div className="metric"><span>Lines</span><strong>{pay.totals.lines}</strong></div></div>
   <div className="scroll"><table><thead><tr><th>Staff</th><th>Base</th><th>Bonuses</th><th>Deductions</th><th>Tax</th><th>Net</th><th>Status</th><th className="no-print"></th></tr></thead><tbody>
   {pay.staff.map(s=>{const l=line(s.staffId);return <tr key={s.staffId}><td><b>{s.firstName} {s.lastName}</b><br/><span className="muted">{lc(s.role)}</span></td><td>{l?naira(l.baseSalary):"—"}</td><td>{l?naira(l.bonuses):"—"}</td><td>{l?naira(l.deductions):"—"}</td><td>{l?naira(l.tax):"—"}</td><td><b>{l?naira(l.netPay):"—"}</b></td><td>{l?lc(l.status):"not prepared"}</td>
    <td className="no-print"><div className="actions" style={{gap:".3rem"}}>{(!l||l.status==="DRAFT")&&<button className="secondary" onClick={()=>setEdit({staff:s,line:l})}>{l?"Edit":"Prepare"}</button>}
     {l?.status==="DRAFT"&&pay.canApprove&&<button className="secondary" disabled={busy} onClick={()=>write("payroll.approve",{payrollId:l.payrollId},"Approve "+naira(l.netPay)+" net pay for "+s.firstName+" "+s.lastName+"?")}>Approve</button>}
     {l?.status==="APPROVED"&&<button className="secondary" disabled={busy} onClick={()=>write("payroll.pay",{payrollId:l.payrollId},"Record that "+naira(l.netPay)+" has been paid to "+s.firstName+" "+s.lastName+"?")}>Mark paid</button>}
     {l&&["DRAFT","APPROVED"].includes(l.status)&&pay.canApprove&&<button className="secondary" disabled={busy} onClick={()=>write("payroll.cancel",{payrollId:l.payrollId},"Cancel this payroll line?")}>Cancel</button>}</div></td></tr>})}</tbody></table></div></section>}
  {tab==="payroll"&&edit&&<section className="panel no-print"><h2>{edit.staff.firstName} {edit.staff.lastName} · {month}</h2>
   <form onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));write("payroll.save",{staffId:edit.staff.staffId,monthYear:month,baseSalary:Number(v.baseSalary).toFixed(2),bonuses:Number(v.bonuses||0).toFixed(2),deductions:Number(v.deductions||0).toFixed(2),tax:Number(v.tax||0).toFixed(2)});}}><div className="grid">
    {[["baseSalary","Base salary (₦)",true],["bonuses","Bonuses and allowances (₦)"],["deductions","Deductions (₦)"],["tax","PAYE tax (₦)"]].map(([k,l,r])=><label key={k}>{l}<input name={k} type="number" min="0" step="0.01" required={!!r} defaultValue={edit.line?.[k]??(r?"":"0")}/></label>)}</div>
    <div className="actions"><button disabled={busy}>Save draft</button><button type="button" className="secondary" onClick={()=>setEdit(null)}>Cancel</button></div></form></section>}
  {tab==="expenses"&&exp&&<><section className="panel no-print"><h2>Record expense</h2>
   <form onSubmit={e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));write("expense.record",{amount:Number(v.amount).toFixed(2),category:v.category,description:v.description,date:v.date},"Record "+naira(v.amount)+" for "+v.category+"?").then(ok=>ok&&e.target.reset());}}><div className="grid">
    <label>Amount (₦)<input name="amount" type="number" min="0.01" step="0.01" required/></label><label>Category<input name="category" required minLength={2} maxLength={80} list="cats"/></label><label>Date<input name="date" type="date" required defaultValue={new Date().toISOString().slice(0,10)} max={new Date().toISOString().slice(0,10)}/></label></div>
    <datalist id="cats">{CATS.map(c=><option key={c} value={c}/>)}</datalist><label>Description<input name="description" required minLength={3} maxLength={2000}/></label><button disabled={busy}>Record expense</button></form></section>
   <section className="panel"><h2>Expenses · {exp.monthYear}</h2>
    {exp.byCategory.length>0&&<div className="actions">{exp.byCategory.map(c=><div key={c.category} className="metric"><span>{c.category}</span><strong>{naira(c.total)}</strong></div>)}</div>}
    {!exp.expenses.length?<p className="muted">No expenses this month.</p>:<div className="scroll"><table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th>Status</th><th>Recorded / approved</th><th className="no-print"></th></tr></thead><tbody>
    {exp.expenses.map(x=><tr key={x.expenseId}><td>{when(x.date,true)}</td><td>{x.category}</td><td>{x.description}</td><td>{naira(x.amount)}</td><td>{lc(x.status)}</td><td>{x.recordedBy}{x.approvedBy?<><br/><span className="muted">approved: {x.approvedBy}</span></>:null}</td>
     <td className="no-print"><div className="actions" style={{gap:".3rem"}}>{x.status==="DRAFT"&&exp.canApprove&&<button className="secondary" disabled={busy} onClick={()=>write("expense.approve",{expenseId:x.expenseId},"Approve "+naira(x.amount)+" for "+x.category+"?")}>Approve</button>}
      {x.status==="APPROVED"&&<button className="secondary" disabled={busy} onClick={()=>write("expense.pay",{expenseId:x.expenseId},"Record payment of "+naira(x.amount)+"?")}>Mark paid</button>}
      {["DRAFT","APPROVED"].includes(x.status)&&exp.canApprove&&<button className="secondary" disabled={busy} onClick={()=>write("expense.cancel",{expenseId:x.expenseId},"Cancel this expense?")}>Cancel</button>}</div></td></tr>)}</tbody></table></div>}</section></>}
  {tab==="slips"&&<section className="panel"><h2>My payslips</h2>{!slips?<p className="muted">Loading…</p>:!slips.length?<p className="muted">No approved payslips yet.</p>:
   <div className="scroll"><table><thead><tr><th>Month</th><th>Base</th><th>Bonuses</th><th>Deductions</th><th>Tax</th><th>Net</th><th>Status</th></tr></thead><tbody>{slips.map(s=><tr key={s.monthYear}><td>{s.monthYear}</td><td>{naira(s.baseSalary)}</td><td>{naira(s.bonuses)}</td><td>{naira(s.deductions)}</td><td>{naira(s.tax)}</td><td><b>{naira(s.netPay)}</b></td><td>{lc(s.status)}</td></tr>)}</tbody></table></div>}</section>}
 </Shell>;
}
