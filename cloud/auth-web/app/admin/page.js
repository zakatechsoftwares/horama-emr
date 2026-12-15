"use client";
import HoramaWorkspace from "../../lib/horama/workspace.js";
import {AdminDashboardError} from "../../lib/horama/adapter.js";
import AdminDashboard from "../../lib/horama/generated/admin-dashboard.js";

export default function AdminWorkspace(){
 return <HoramaWorkspace title="Admin Panel" subtitle="User management & system configuration">
  <AdminDashboardError/><AdminDashboard/>
 </HoramaWorkspace>;
}
