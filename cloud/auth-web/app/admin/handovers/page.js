"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/admin-handovers.js";
export default function SharedPage(){
 return <HoramaWorkspace title="Facility Handovers" subtitle="Audit all shift handovers across all departments" roles={["ADMIN","PROPRIETOR"]}><Page/></HoramaWorkspace>;
}
