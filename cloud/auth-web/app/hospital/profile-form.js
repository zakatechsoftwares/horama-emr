"use client";
import {useState} from "react";

const fields=[
 ["displayName","Display name",200],["address","Address",1000],["email","Email",254],
 ["phone","Phone",50],["tagline","Tagline",200],["primaryColor","Brand colour",7]
];
export default function HospitalProfile({current,hospital,disabled,save}){
 const revision=current?.revision??0,profile=current?.profile??{};
 const [logo,setLogo]=useState(profile.logo??null),[error,setError]=useState(""),[reading,setReading]=useState(false);
 async function chooseLogo(event){
  const file=event.currentTarget.files?.[0];
  if(!file)return;
  setError("");
  if(!["image/png","image/jpeg"].includes(file.type)||file.size>2*1024*1024){setError("Choose a PNG or JPEG under 2 MB.");return;}
  setReading(true);
  let bitmap;
  try{
   bitmap=await createImageBitmap(file);
   const canvas=document.createElement("canvas"),factor=Math.min(1,128/Math.max(bitmap.width,bitmap.height));
   canvas.width=Math.max(1,Math.round(bitmap.width*factor));
   canvas.height=Math.max(1,Math.round(bitmap.height*factor));
   const context=canvas.getContext("2d");
   context.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const resized=canvas.toDataURL("image/png");
   if(resized.length>32022)throw Error();
   setLogo(resized);
  }catch{setError("Could not prepare this logo. Try a simpler image.");}
  finally{bitmap?.close();setReading(false);}
 }
 function submit(event){
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  save({action:"UPDATE_PROFILE",revision,profile:{...Object.fromEntries(fields.map(([key])=>[key,String(form.get(key)).trim()])),timezone:"Africa/Lagos",logo}});
 }
 return <section className="panel"><h2>Hospital profile and branding</h2>
  <form onSubmit={submit}><fieldset disabled={disabled||reading}>
   <div className="grid">{fields.map(([key,label,maxLength])=><label key={key}>{label}<input
    name={key} type={key==="email"?"email":key==="primaryColor"?"color":key==="phone"?"tel":"text"}
    required={key!=="tagline"} maxLength={maxLength} defaultValue={profile[key]??(key==="displayName"?hospital.name:key==="primaryColor"?"#173248":"")}/></label>)}</div>
   <label>Hospital logo<input type="file" accept="image/png,image/jpeg" onChange={chooseLogo}/></label>
   {logo&&<div className="actions"><img src={logo} alt="Hospital logo preview" style={{maxHeight:60,maxWidth:120}}/><button type="button" className="secondary" onClick={()=>setLogo(null)}>Remove logo</button></div>}
   <p className="muted">The display name, colour and logo appear on document letterheads.</p>
   {error&&<p role="alert">{error}</p>}
   <button type="submit">Save hospital profile</button>
  </fieldset></form>
 </section>;
}
