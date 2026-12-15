"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import RadiologyQueue from "../../../lib/horama/generated/radiology-queue.js";

export default function SharedPage(){
 return <HoramaWorkspace title="Radiology" subtitle="Imaging queue & report entry" roles={["RADIOLOGIST"]} staffWorkspace><RadiologyQueue/></HoramaWorkspace>;
}
