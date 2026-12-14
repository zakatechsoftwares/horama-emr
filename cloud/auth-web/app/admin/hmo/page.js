"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/hmo-companies.js";
export default function SharedPage(){
 return <HoramaWorkspace title="HMO Companies" subtitle="Manage insurance companies and their WhatsApp contact numbers" roles={["ADMIN"]} ><Page/></HoramaWorkspace>;
}
