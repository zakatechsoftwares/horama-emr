"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/lab-dashboard.js";
export default function SharedPage(){
 return <HoramaWorkspace title="Laboratory Dashboard" subtitle="Overview of daily operations and lab queue" roles={["LAB_TECHNICIAN","LAB_SCIENTIST"]} staffWorkspace><Page/></HoramaWorkspace>;
}
