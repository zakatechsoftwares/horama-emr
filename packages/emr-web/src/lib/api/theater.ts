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
  patient: { id: string; hospitalNumber: string; firstName: string; lastName: string; dob: string | null; gender: string | null };
  theaterRoom: { id: string; name: string } | null;
  surgeon: { id: string; firstName: string; lastName: string };
  anaesthetist: { id: string; firstName: string; lastName: string } | null;
  scrubNurse: { id: string; firstName: string; lastName: string } | null;
  circulatingNurse: { id: string; firstName: string; lastName: string } | null;
}

export interface BookableEncounter {
  id: string;
  createdAt: string;
  admissionId: string | null;
  managementPlan: string | null;
  surgicalServices: { id: string; name: string }[];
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

export const getTheaterCases = async (params?: { date?: string; status?: string; theaterRoomId?: string }): Promise<TheaterCase[]> => {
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

export const bookTheaterCase = async (payload: {
  patientId: string; encounterId: string; admissionId?: string | null; theaterRoomId?: string | null;
  procedureName: string; priority?: string; scheduledStart: string; scheduledEnd?: string;
  surgeonId: string; anaesthetistId?: string; scrubNurseId?: string; circulatingNurseId?: string;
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
