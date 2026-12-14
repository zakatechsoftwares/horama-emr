import {notFound} from "next/navigation";
import LoginForm from "../../../../lib/login-form";
import {isHospitalSlug,hospitalLabel} from "../../../../lib/hospital-sign-in.mjs";

export async function generateMetadata({params}){
 const {slug}=await params;
 return isHospitalSlug(slug)?{title:hospitalLabel(slug)+" staff sign-in | Zakatech EMR Cloud"}:{title:"Zakatech EMR Cloud"};
}

export default async function HospitalLogin({params}){
 const {slug}=await params;
 if(!isHospitalSlug(slug))notFound();
 return <LoginForm hospital={slug}/>;
}
