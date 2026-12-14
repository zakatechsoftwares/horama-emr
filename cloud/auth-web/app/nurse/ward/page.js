"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import WardBoard from "../../../lib/horama/generated/ward-board.js";

export default function SharedPage(){
 return <HoramaWorkspace title="Ward & Bed Board" subtitle="Live view of hospital inpatient occupancy" roles={["NURSE"]} staffWorkspace><WardBoard/></HoramaWorkspace>;
}
