import { api } from "../api";

export interface PhysioSession {
  id: string;
  patientId: string;
  admissionId: string | null;
  encounterId: string | null;
  sessionDate: string;
  exercisesPrescribed: string;
  painScore: number | null;
  mobilityScore: number | null;
  progressNotes: string | null;
  nextFollowUpDate: string | null;
  createdAt: string;
  therapist: { id: string; firstName: string; lastName: string };
}

export interface UpcomingPhysioSession extends PhysioSession {
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string };
}

export const getPatientPhysioSessions = async (patientId: string): Promise<PhysioSession[]> => {
  const { data } = await api.get(`/physio/patient/${patientId}`);
  return data;
};

export const getUpcomingPhysioSessions = async (): Promise<UpcomingPhysioSession[]> => {
  const { data } = await api.get("/physio/upcoming");
  return data;
};

export const createPhysioSession = async (payload: {
  patientId: string; admissionId?: string; encounterId?: string; sessionDate?: string;
  therapistId?: string; exercisesPrescribed: string; painScore?: number; mobilityScore?: number;
  progressNotes?: string; nextFollowUpDate?: string;
}): Promise<PhysioSession> => {
  const { data } = await api.post("/physio", payload);
  return data;
};
