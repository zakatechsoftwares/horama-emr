"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/doctor-inpatients.js";

export default function SharedPage(){
 return <HoramaWorkspace title="My Inpatients" subtitle="Ward rounds and admissions" roles={["DOCTOR"]} staffWorkspace><Page/></HoramaWorkspace>;
}
