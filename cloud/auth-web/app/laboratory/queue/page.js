"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/lab-queue.js";

export default function SharedPage(){
 return <HoramaWorkspace title="Laboratory Queue" subtitle="Manage test requests and results" roles={["LAB_TECHNICIAN","LAB_SCIENTIST"]} staffWorkspace><Page/></HoramaWorkspace>;
}
