"use client";
import HoramaWorkspace from "../../lib/horama/workspace.js";
import Page from "../../lib/horama/generated/pharmacy-queue.js";

export default function SharedPage(){
 return <HoramaWorkspace title="Pharmacy" subtitle="Prescription queue & dispensing" roles={["PHARMACIST"]} staffWorkspace><Page/></HoramaWorkspace>;
}
