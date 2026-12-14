"use client";
import HoramaWorkspace from "../../../lib/horama/workspace.js";
import Page from "../../../lib/horama/generated/theater-rooms.js";

export default function AdminPage(){
 return <HoramaWorkspace title="Theater Rooms" subtitle="Manage operating theater rooms for case scheduling" roles={["ADMIN","PROPRIETOR"]}><Page/></HoramaWorkspace>;
}
