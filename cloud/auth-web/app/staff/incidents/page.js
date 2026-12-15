"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/staff-incidents.js";
export default function SharedPage(){
 return <HoramaWorkspace title="Incident Reports" subtitle="Report incidents or follow up on existing reports" roles={null} staffWorkspace><Page/></HoramaWorkspace>;
}
