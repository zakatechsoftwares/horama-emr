"use client";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { Calendar, dateFnsLocalizer, View, Views } from "react-big-calendar";
import { format, parse, startOfWeek, getDay } from "date-fns";
import { enUS } from "date-fns/locale/en-US";
import "react-big-calendar/lib/css/react-big-calendar.css";
import { useAuthStore } from "@/store/authStore";
import toast from "react-hot-toast";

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

export default function DoctorAppointmentsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [view, setView] = useState<View>(Views.WEEK);
  const [date, setDate] = useState<Date>(new Date());
  
  const [selectedEvent, setSelectedEvent] = useState<any>(null);
  const [isBooking, setIsBooking] = useState(false);
  const [bookingSlot, setBookingSlot] = useState<{ start: Date; end: Date } | null>(null);

  const [isRescheduling, setIsRescheduling] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");

  const [form, setForm] = useState({ patientId: "", reason: "", notes: "" });

  const { data, isLoading } = useQuery({
    queryKey: ["doctor-appointments", user?.id],
    queryFn: () => api.get(`/appointments?doctorId=${user?.id}`).then((r) => r.data),
    enabled: !!user?.id,
  });

  const { data: patientsData } = useQuery({
    queryKey: ["patients"],
    queryFn: () => api.get(`/patients`).then((r) => r.data),
  });

  const appointments = data?.data || [];
  const patients = patientsData?.data || [];

  const events = useMemo(() => {
    return appointments.map((appt: any) => {
      // Create a 30-minute block for the appointment
      const start = new Date(appt.date);
      const end = new Date(start.getTime() + 30 * 60000);
      return {
        id: appt.id,
        title: `${appt.patient?.firstName} ${appt.patient?.lastName} - ${appt.reason}`,
        start,
        end,
        resource: appt,
      };
    });
  }, [appointments]);

  const updateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.patch(`/appointments/${id}`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["doctor-appointments"] });
      toast.success("Appointment updated");
      setSelectedEvent(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to update appointment"),
  });

  const rescheduleMutation = useMutation({
    mutationFn: ({ id, date }: { id: string; date: string }) => api.patch(`/appointments/${id}`, { date }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["doctor-appointments"] });
      toast.success("Appointment rescheduled successfully");
      setIsRescheduling(false);
      setSelectedEvent(null);
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to reschedule"),
  });

  const createMutation = useMutation({
    mutationFn: (newAppt: any) => api.post("/appointments", newAppt),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["doctor-appointments"] });
      toast.success("Appointment scheduled successfully");
      setIsBooking(false);
      setForm({ patientId: "", reason: "", notes: "" });
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to schedule appointment"),
  });

  if (isLoading) return <div className="p-8 flex justify-center">Loading...</div>;

  return (
    <>
      <TopBar title="My Appointments" subtitle="Manage your daily scheduling" />
      <div className="page-content" style={{ height: "calc(100vh - 100px)", display: "flex", flexDirection: "column" }}>
        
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
            onSelectSlot={(slotInfo) => {
              setBookingSlot({ start: slotInfo.start, end: slotInfo.end });
              setIsBooking(true);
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
                <button onClick={() => { setSelectedEvent(null); setIsRescheduling(false); }} className="btn btn-secondary">✕</button>
              </div>
              
              {!isRescheduling ? (
                <>
                  <div style={{ padding: "20px 0" }}>
                    <p><strong>Patient:</strong> {selectedEvent.patient?.firstName} {selectedEvent.patient?.lastName} ({selectedEvent.patient?.hospitalNumber})</p>
                    <p><strong>Date & Time:</strong> {format(new Date(selectedEvent.date), "PPP p")}</p>
                    <p><strong>Reason:</strong> {selectedEvent.reason}</p>
                    {selectedEvent.notes && <p><strong>Notes:</strong> {selectedEvent.notes.replace(/\[SCHEDULER_ID:.*?\]/g, '')}</p>}
                    <p><strong>Status:</strong> <span className="badge badge-amber">{selectedEvent.status}</span></p>
                  </div>
                  <div className="modal-actions" style={{ justifyContent: "space-between" }}>
                    <div style={{ display: "flex", gap: 8 }}>
                      {selectedEvent.status === "PENDING" && (
                        <button className="btn btn-primary" onClick={() => updateMutation.mutate({ id: selectedEvent.id, status: "CONFIRMED" })}>Confirm</button>
                      )}
                      {selectedEvent.status === "CONFIRMED" && (
                        <button className="btn btn-primary" onClick={() => updateMutation.mutate({ id: selectedEvent.id, status: "COMPLETED" })}>Mark Completed</button>
                      )}
                      
                      {/* Reschedule Button only for the doctor who created it */}
                      {(selectedEvent.notes?.includes(`[SCHEDULER_ID:${user?.id}]`) || selectedEvent.doctorId === user?.id) && (
                        <button className="btn btn-secondary" onClick={() => {
                          const d = new Date(selectedEvent.date);
                          setRescheduleDate(format(d, "yyyy-MM-dd"));
                          setRescheduleTime(format(d, "HH:mm"));
                          setIsRescheduling(true);
                        }}>Reschedule</button>
                      )}
                    </div>
                    <button className="btn btn-danger" onClick={() => updateMutation.mutate({ id: selectedEvent.id, status: "CANCELLED" })}>Cancel Appt</button>
                  </div>
                </>
              ) : (
                <div style={{ padding: "20px 0", display: "flex", flexDirection: "column", gap: 16 }}>
                  <div>
                    <label className="form-label">New Date</label>
                    <input type="date" className="form-control" value={rescheduleDate} onChange={e => setRescheduleDate(e.target.value)} />
                  </div>
                  <div>
                    <label className="form-label">New Time</label>
                    <input type="time" className="form-control" value={rescheduleTime} onChange={e => setRescheduleTime(e.target.value)} />
                  </div>
                  <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
                    <button className="btn btn-primary" onClick={() => {
                      if (!rescheduleDate || !rescheduleTime) return toast.error("Select date and time");
                      const dt = new Date(`${rescheduleDate}T${rescheduleTime}`);
                      rescheduleMutation.mutate({ id: selectedEvent.id, date: dt.toISOString() });
                    }} disabled={rescheduleMutation.isPending}>
                      {rescheduleMutation.isPending ? "Saving..." : "Save New Time"}
                    </button>
                    <button className="btn btn-secondary" onClick={() => setIsRescheduling(false)}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Book Appointment Modal */}
        {isBooking && bookingSlot && (
          <div className="modal-overlay">
            <div className="modal-content animate-fade-up" style={{ maxWidth: 500 }}>
              <div className="modal-header">
                <h3>Schedule Appointment</h3>
                <button onClick={() => setIsBooking(false)} className="btn btn-secondary">✕</button>
              </div>
              <div style={{ padding: "20px 0", display: "flex", flexDirection: "column", gap: 16 }}>
                <div>
                  <label>Date & Time</label>
                  <input className="emr-input" type="text" value={format(bookingSlot.start, "PPP p")} disabled />
                </div>
                <div>
                  <label>Select Patient</label>
                  <SearchableSelect className="emr-input" value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })}>
                    <option value="">-- Choose Patient --</option>
                    {patients.map((p: any) => (
                      <option key={p.id} value={p.id}>{p.firstName} {p.lastName} ({p.hospitalNumber})</option>
                    ))}
                  </SearchableSelect>
                </div>
                <div>
                  <label>Reason for Visit</label>
                  <input className="emr-input" type="text" placeholder="e.g. Follow-up, Routine check" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
                </div>
                <div>
                  <label>Additional Notes (Optional)</label>
                  <textarea className="emr-input" rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </div>
              </div>
              <div className="modal-actions" style={{ justifyContent: "space-between" }}>
                <button className="btn btn-secondary" onClick={() => setIsBooking(false)} disabled={createMutation.isPending}>Cancel</button>
                <button className="btn btn-primary" onClick={() => {
                  if (!form.patientId || !form.reason) return toast.error("Please fill in required fields");
                  createMutation.mutate({
                    patientId: form.patientId,
                    doctorId: user?.id,
                    date: bookingSlot.start.toISOString(),
                    reason: form.reason,
                    notes: form.notes
                  });
                }} disabled={createMutation.isPending}>
                  {createMutation.isPending ? "Scheduling..." : "Schedule Appointment"}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </>
  );
}
