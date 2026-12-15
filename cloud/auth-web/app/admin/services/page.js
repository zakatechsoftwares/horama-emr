"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/services.js";
export default function SharedPage(){
 return <HoramaWorkspace title="Service Prices" subtitle="Manage billable items and fees" roles={["ADMIN","PROPRIETOR"]}><Page/></HoramaWorkspace>;
}
