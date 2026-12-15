"use client";
import HoramaWorkspace from "../../lib/horama/workspace.js";
import Page from "../../lib/horama/generated/reception.js";
export default function SharedPage(){
 return <HoramaWorkspace title="Reception" subtitle="Patient registration & queue management" roles={["RECEPTIONIST","ADMIN","PROPRIETOR"]} staffWorkspace><Page/></HoramaWorkspace>;
}
