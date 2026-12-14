"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/staff-handovers.js";
export default function SharedPage(){
 return <HoramaWorkspace title="Shift Handovers" subtitle="Submit or take over departmental handovers" roles={null} staffWorkspace><Page/></HoramaWorkspace>;
}
