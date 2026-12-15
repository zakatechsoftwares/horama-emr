"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/stock-alerts.js";
export default function SharedPage(){
 return <HoramaWorkspace title="Stock Alerts" subtitle="Low stock & near-expiry warnings" roles={["PHARMACIST"]} staffWorkspace><Page/></HoramaWorkspace>;
}
