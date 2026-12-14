"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/radiology-dashboard.js";
export default function SharedPage(){
 return <HoramaWorkspace title="Radiology Dashboard" subtitle="Overview of daily imaging operations and queue" roles={["RADIOLOGIST"]} staffWorkspace><Page/></HoramaWorkspace>;
}
