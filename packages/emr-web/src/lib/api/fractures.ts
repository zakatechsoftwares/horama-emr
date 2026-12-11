import { api } from "../api";

export interface FractureRecord {
  id: string;
  patientId: string;
  encounterId: string | null;
  admissionId: string | null;
  investigationId: string | null;
  anatomicalSite: string;
  fractureType: string;
  isOpen: boolean;
  isDisplaced: boolean;
  mechanismOfInjury: string | null;
  injuryDateTime: string;
  managementType: "CONSERVATIVE" | "SURGICAL";
  treatmentPlan: string | null;
  healingStatus: string | null;
  healingNotes: string | null;
  createdAt: string;
  recordedBy: { id: string; firstName: string; lastName: string };
}

export const getPatientFractures = async (patientId: string): Promise<FractureRecord[]> => {
  const { data } = await api.get(`/fractures/patient/${patientId}`);
  return data;
};

export const getEncounterFractures = async (encounterId: string): Promise<FractureRecord[]> => {
  const { data } = await api.get(`/fractures/encounter/${encounterId}`);
  return data;
};

export const getFracture = async (id: string): Promise<FractureRecord> => {
  const { data } = await api.get(`/fractures/${id}`);
  return data;
};

export const createFracture = async (payload: {
  patientId: string; encounterId?: string; admissionId?: string; investigationId?: string;
  anatomicalSite: string; fractureType: string; isOpen?: boolean; isDisplaced?: boolean;
  mechanismOfInjury?: string; injuryDateTime: string; managementType: "CONSERVATIVE" | "SURGICAL";
  treatmentPlan?: string; healingStatus?: string; healingNotes?: string;
}): Promise<FractureRecord> => {
  const { data } = await api.post("/fractures", payload);
  return data;
};

export const updateFractureHealing = async (id: string, payload: {
  healingStatus?: string; healingNotes?: string; treatmentPlan?: string;
}): Promise<FractureRecord> => {
  const { data } = await api.patch(`/fractures/${id}`, payload);
  return data;
};
