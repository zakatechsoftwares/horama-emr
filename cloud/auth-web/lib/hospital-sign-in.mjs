export const isHospitalSlug=value=>typeof value==="string"&&/^[a-z0-9][a-z0-9-]{1,62}$/.test(value);
export const hospitalSignInPath=slug=>isHospitalSlug(slug)?"/h/"+slug+"/login":"/login";
export const hospitalWorkspacePath=slug=>isHospitalSlug(slug)?"/hospital?site="+slug:"/hospital";

export function hospitalLabel(slug){
 return slug.split("-").filter(Boolean).map(word=>word.charAt(0).toUpperCase()+word.slice(1)).join(" ");
}

export function resolveHospital(hospitals,{id,slug}){
 const requested=slug!==null||id!==null;
 if(requested){
  const match=hospitals.find(hospital=>(slug===null||hospital.slug===slug)&&(id===null||hospital.id===id));
  return {selected:match?.id||"",unavailable:!match};
 }
 return {selected:hospitals.length===1?hospitals[0].id:"",unavailable:false};
}
