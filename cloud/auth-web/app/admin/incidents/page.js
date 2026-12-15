"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/admin-incidents.js";

export default function AdminPage(){
 return <HoramaWorkspace title="Incident Management" subtitle="Review and respond to facility incidents" roles={["ADMIN","PROPRIETOR"]}><Page/></HoramaWorkspace>;
}
