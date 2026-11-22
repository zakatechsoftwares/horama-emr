import { api } from "../api";

export interface TheaterRoom {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface TheaterCase {
  id: string;
  procedureName: string;
  priority: string;
  scheduledStart: string;
  scheduledEnd: string | null;
  status: "SCHEDULED" | "READY" | "CHECKED_IN" | "IN_PROGRESS" | "RECOVERY" | "COMPLETED" | "CANCELLED";
  cancelReason: string | null;
  signInData: any;
  signInConfirmedAt: string | null;
  timeOutData: any;
  timeOutConfirmedAt: string | null;
  signOutData: any;
  signOutConfirmedAt: string | null;
  operationNoteId: string | null;
  encounterId: string;
  admissionId: string | null;
  hasConsent: boolean;
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string; dob: string | null; gender: string | null };
  theaterRoom: { id: string; name: string } | null;
  surgeon: { id: string; firstName: string; lastName: string };
  anaesthetist: { id: string; firstName: string; lastName: string } | null;
  scrubNurse: { id: string; firstName: string; lastName: string } | null;
  circulatingNurse: { id: string; firstName: string; lastName: string } | null;
  anaesthesiaRecord: { id: string; status: "IN_PROGRESS" | "COMPLETED" } | null;
}

export interface AnaesthesiaObservation {
  id: string;
  observationTime: string;
  systolicBp: number | null;
  diastolicBp: number | null;
  meanArterialPressure: number | null;
  pulseBpm: number | null;
  spo2: number | null;
  etco2: number | null;
  respiratoryRate: number | null;
  temperatureC: string | null;
  fio2Percent: number | null;
  notes: string | null;
  recordedBy: { id: string; firstName: string; lastName: string };
}

// A plain string, not a fixed union — MEDICATION/FLUID/BLOOD_PRODUCT/COMPLICATION/NOTE
// are the suggested defaults offered in the UI, but the user can also record an
// arbitrary custom category.
export interface AnaesthesiaEvent {
  id: string;
  eventTime: string;
  type: string;
  description: string;
  doseOrVolume: string | null;
  recordedBy: { id: string; firstName: string; lastName: string };
}

export interface AnaesthesiaRecord {
  id: string;
  theaterCaseId: string;
  asaGrade: string | null;
  anaesthesiaTechnique: string[];
  airwayDevice: string | null;
  airwayDetails: string | null;
  monitorsUsed: string[];
  positioning: string | null;
  preOpAssessmentNotes: string | null;
  anaesthesiaStartTime: string | null;
  inductionTime: string | null;
  procedureStartTime: string | null;
  procedureEndTime: string | null;
  reversalTime: string | null;
  extubationTime: string | null;
  anaesthesiaEndTime: string | null;
  totalFluidsMl: number | null;
  totalBloodLossMl: number | null;
  urineOutputMl: number | null;
  complications: string | null;
  postOpInstructions: string | null;
  status: "IN_PROGRESS" | "COMPLETED";
  anaesthetist: { id: string; firstName: string; lastName: string } | null;
  createdBy: { id: string; firstName: string; lastName: string };
  observations: AnaesthesiaObservation[];
  events: AnaesthesiaEvent[];
}

export interface BookableEncounter {
  id: string;
  createdAt: string;
  admissionId: string | null;
  managementPlan: string | null;
  surgicalServices: { id: string; name: string }[];
  doctor: { id: string; firstName: string; lastName: string } | null;
}

export interface BookablePatient {
  id: string;
  hospitalNumber: string;
  firstName: string;
  lastName: string;
  encounterDate: string;
  doctor: { id: string; firstName: string; lastName: string } | null;
}

export const getTheaterRooms = async (): Promise<TheaterRoom[]> => {
  const { data } = await api.get("/theater/rooms");
  return data;
};

export const createTheaterRoom = async (payload: { name: string; description?: string }): Promise<TheaterRoom> => {
  const { data } = await api.post("/theater/rooms", payload);
  return data;
};

export const updateTheaterRoom = async (id: string, payload: Partial<Pick<TheaterRoom, "name" | "description" | "isActive">>): Promise<TheaterRoom> => {
  const { data } = await api.patch(`/theater/rooms/${id}`, payload);
  return data;
};

export const getTheaterCases = async (params?: { date?: string; status?: string; theaterRoomId?: string; labourRecordId?: string; admissionId?: string }): Promise<TheaterCase[]> => {
  const { data } = await api.get("/theater/cases", { params });
  return data;
};

export const getTheaterCase = async (id: string): Promise<TheaterCase & { consent: { id: string; consentGiven: boolean } | null }> => {
  const { data } = await api.get(`/theater/cases/${id}`);
  return data;
};

export const getBookableEncounters = async (patientId: string): Promise<BookableEncounter[]> => {
  const { data } = await api.get(`/theater/bookable-encounters/${patientId}`);
  return data;
};

export const getBookablePatients = async (): Promise<BookablePatient[]> => {
  const { data } = await api.get("/theater/bookable-patients");
  return data;
};

export const bookTheaterCase = async (payload: {
  patientId: string; encounterId?: string; admissionId?: string | null; theaterRoomId?: string | null;
  procedureName: string; priority?: string; scheduledStart: string; scheduledEnd?: string;
  surgeonId: string; anaesthetistId?: string; scrubNurseId?: string; circulatingNurseId?: string;
  labourRecordId?: string; surgicalServiceId?: string;
}): Promise<TheaterCase> => {
  const { data } = await api.post("/theater/cases", payload);
  return data;
};

export const updateTheaterCase = async (id: string, payload: Record<string, any>): Promise<TheaterCase> => {
  const { data } = await api.patch(`/theater/cases/${id}`, payload);
  return data;
};

export const clearTheaterCase = async (id: string): Promise<TheaterCase> => {
  const { data } = await api.patch(`/theater/cases/${id}/clear`);
  return data;
};

export const updateTheaterChecklist = async (id: string, phase: "signIn" | "timeOut" | "signOut", data: Record<string, any>): Promise<TheaterCase> => {
  const { data: res } = await api.patch(`/theater/cases/${id}/checklist`, { phase, data });
  return res;
};

export const recordTheaterOperationNote = async (id: string, payload: Record<string, any>): Promise<{ operationNote: any; theaterCase: TheaterCase }> => {
  const { data } = await api.post(`/theater/cases/${id}/operation-note`, payload);
  return data;
};

// ── Intraoperative anaesthetic monitoring record ────────────────────────────

export const getAnaesthesiaRecord = async (theaterCaseId: string): Promise<AnaesthesiaRecord | null> => {
  const { data } = await api.get(`/theater/cases/${theaterCaseId}/anaesthesia`);
  return data;
};

export const startAnaesthesiaRecord = async (theaterCaseId: string, payload: Record<string, any>): Promise<AnaesthesiaRecord> => {
  const { data } = await api.post(`/theater/cases/${theaterCaseId}/anaesthesia`, payload);
  return data;
};

export const updateAnaesthesiaRecord = async (id: string, payload: Record<string, any>): Promise<AnaesthesiaRecord> => {
  const { data } = await api.patch(`/theater/anaesthesia/${id}`, payload);
  return data;
};

export const addAnaesthesiaObservation = async (id: string, payload: Record<string, any>): Promise<AnaesthesiaObservation> => {
  const { data } = await api.post(`/theater/anaesthesia/${id}/observations`, payload);
  return data;
};

export const addAnaesthesiaEvent = async (id: string, payload: Record<string, any>): Promise<AnaesthesiaEvent> => {
  const { data } = await api.post(`/theater/anaesthesia/${id}/events`, payload);
  return data;
};

export const completeAnaesthesiaRecord = async (id: string): Promise<AnaesthesiaRecord> => {
  const { data } = await api.patch(`/theater/anaesthesia/${id}/complete`);
  return data;
};
