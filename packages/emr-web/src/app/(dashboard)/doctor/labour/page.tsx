import LabourDashboard from "@/components/labour/LabourDashboard";
import { TopBar } from "@/components/TopBar";

export default function DoctorLabourPage() {
  return (
    <>
      <TopBar title="Labour Ward Dashboard" subtitle="Manage active labour patients" />
      <div className="page-content">
        <LabourDashboard />
      </div>
    </>
  );
}
