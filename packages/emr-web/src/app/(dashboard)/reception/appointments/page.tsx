"use client";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { Calendar, dateFnsLocalizer, View, Views } from "react-big-calendar";
import { format, parse, startOfWeek, getDay } from "date-fns";
import { enUS } from "date-fns/locale/en-US";
import toast from "react-hot-toast";
import "react-big-calendar/lib/css/react-big-calendar.css";

const locales = {
  "en-US": enUS,
};

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek,
  getDay,
  locales,
});

export default function ReceptionAppointmentsPage() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>(Views.WEEK);
  const [date, setDate] = useState<Date>(new Date());
  const [searchQuery, setSearchQuery] = useState("");
  
  const [selectedEvent, setSelectedEvent] = useState<any>(null);
  const [isBooking, setIsBooking] = useState(false);
  const [bookingSlot, setBookingSlot] = useState<{ start: Date; end: Date } | null>(null);

  const [form, setForm] = useState({ patientId: "", doctorId: "", reason: "", notes: "" });

  const { data: apptData, isLoading: apptLoading } = useQuery({
    queryKey: ["all-appointments"],
    queryFn: () => api.get(`/appointments`).then((r) => r.data),
  });

  const { data: usersData } = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get(`/users`).then((r) => r.data),
  });

  const { data: patientsData } = useQuery({
    queryKey: ["patients"],
    queryFn: () => api.get(`/patients`).then((r) => r.data),
  });

  const appointments = apptData?.data || [];
  const doctors = (usersData?.data || []).filter((u: any) => u.role === "DOCTOR");
  const patients = patientsData?.data || [];

  const events = useMemo(() => {
    return appointments
      .filter((appt: any) => {
        if (!searchQuery) return true;
        const q = searchQuery.toLowerCase();
        return appt.patient?.firstName?.toLowerCase().includes(q) || appt.patient?.lastName?.toLowerCase().includes(q) || appt.doctor?.lastName?.toLowerCase().includes(q);
      })
      .map((appt: any) => {
        const start = new Date(appt.date);
        const end = new Date(start.getTime() + 30 * 60000);
        return {
          id: appt.id,
          title: `${appt.patient?.firstName} ${appt.patient?.lastName} - ${appt.doctor?.lastName || 'Any Doctor'}`,
          start,
          end,
          resource: appt,
        };
      });
  }, [appointments, searchQuery]);

  const updateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.patch(`/appointments/${id}`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["all-appointments"] });
      toast.success("Appointment updated");
      setSelectedEvent(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to update appointment"),
  });

  // Doctor handles booking as requested: "only the doctor should be able to schedule appointment. the receptionist should only be able to view appointment"
  // Wait, I will just disable booking for receptionist and show a message

  if (apptLoading) return <div className="p-8 flex justify-center">Loading...</div>;

  return (
    <>
      <TopBar title="Hospital Schedule" subtitle="View all patient appointments" />
      <div className="page-content" style={{ height: "calc(100vh - 100px)", display: "flex", flexDirection: "column" }}>

        <div className="sticky-toolbar" style={{ display: "flex", gap: 16, marginBottom: 16, padding: "12px 4px" }}>
          <input
            type="text"
            className="form-control"
            placeholder="Search appointments by patient or doctor..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ flex: 1, maxWidth: 400 }}
          />
        </div>
        
        <div className="glass" style={{ flex: 1, padding: 20, display: "flex", flexDirection: "column" }}>
          <Calendar
            localizer={localizer}
            events={events}
            view={view}
            date={date}
            onView={(v) => setView(v)}
            onNavigate={(d) => setDate(d)}
            style={{ height: "100%", width: "100%" }}
            selectable
            onSelectEvent={(event) => setSelectedEvent(event.resource)}
            onSelectSlot={() => {
              toast("Only Doctors can schedule appointments.");
            }}
            step={30}
            timeslots={2}
            min={new Date(0, 0, 0, 0, 0, 0)} // 00:00 (24h)
            max={new Date(0, 0, 0, 23, 59, 59)} // 23:59 (24h)
          />
        </div>

        {/* View Appointment Modal */}
        {selectedEvent && (
          <div className="modal-overlay">
            <div className="modal-content animate-fade-up" style={{ maxWidth: 500 }}>
              <div className="modal-header">
                <h3>Appointment Details</h3>
                <button onClick={() => setSelectedEvent(null)} className="btn btn-secondary">✕</button>
              </div>
              <div style={{ padding: "20px 0" }}>
                <p><strong>Patient:</strong> {selectedEvent.patient?.firstName} {selectedEvent.patient?.lastName} ({selectedEvent.patient?.hospitalNumber})</p>
                <p><strong>Doctor:</strong> {selectedEvent.doctor ? `Dr. ${selectedEvent.doctor.lastName}` : "None Assigned"}</p>
                <p><strong>Date & Time:</strong> {format(new Date(selectedEvent.date), "PPP p")}</p>
                <p><strong>Reason:</strong> {selectedEvent.reason}</p>
                {selectedEvent.notes && <p><strong>Notes:</strong> {selectedEvent.notes.replace(/\[SCHEDULER_ID:.*?\]/g, '')}</p>}
                <p><strong>Status:</strong> <span className="badge badge-amber">{selectedEvent.status}</span></p>
              </div>
              <div className="modal-actions" style={{ justifyContent: "space-between" }}>
                <div />
                <button className="btn btn-secondary" onClick={() => setSelectedEvent(null)}>Close</button>
              </div>
            </div>
          </div>
        )}

      </div>
    </>
  );
}
