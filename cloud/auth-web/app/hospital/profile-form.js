"use client";


const fields=[
 ["displayName","Display name",200],["address","Address",1000],["email","Email",254],
 ["phone","Phone",50],["tagline","Tagline",200],["primaryColor","Brand colour",7]
];
export default function HospitalProfile({current,hospital,disabled,save}){
 const revision=current?.revision??0,profile=current?.profile??{};
 function submit(event){
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  save({action:"UPDATE_PROFILE",revision,profile:{...Object.fromEntries(fields.map(([key])=>[key,String(form.get(key)).trim()])),timezone:"Africa/Lagos",logo:null}});
 }
 return <section className="panel"><h2>Hospital profile and branding</h2>
  <form onSubmit={submit}><fieldset disabled={disabled}>
   <div className="grid">{fields.map(([key,label,maxLength])=><label key={key}>{label}<input
    name={key} type={key==="email"?"email":key==="primaryColor"?"color":key==="phone"?"tel":"text"}
    required={key!=="tagline"} maxLength={maxLength} defaultValue={profile[key]??(key==="displayName"?hospital.name:key==="primaryColor"?"#173248":"")}/></label>)}</div>
   <button type="submit">Save hospital profile</button>
  </fieldset></form>
 </section>;
}
