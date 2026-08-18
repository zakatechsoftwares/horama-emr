import { BloodUnitDto, BloodCrossMatchDto, TransfusionRecordDto, TransfusionRequestDto } from "@emr/shared";
import { api } from "../api";

// ─── Inventory ──────────────────────────────────────────────────────────────

export const getBloodUnits = async (params?: { status?: string; bloodGroup?: string; component?: string }): Promise<BloodUnitDto[]> => {
  const { data } = await api.get("/blood-transfusion/units", { params });
  return data;
};

export const receiveBloodUnit = async (payload: Partial<BloodUnitDto>): Promise<BloodUnitDto> => {
  const { data } = await api.post("/blood-transfusion/units", payload);
  return data;
};

export const updateBloodUnit = async (id: string, payload: Partial<BloodUnitDto>): Promise<BloodUnitDto> => {
  const { data } = await api.patch(`/blood-transfusion/units/${id}`, payload);
  return data;
};

// ─── Requests ───────────────────────────────────────────────────────────────

export const getTransfusionRequests = async (params?: { status?: string; patientId?: string }): Promise<TransfusionRequestDto[]> => {
  const { data } = await api.get("/blood-transfusion/requests", { params });
  return data;
};

export const getTransfusionRequest = async (id: string): Promise<TransfusionRequestDto> => {
  const { data } = await api.get(`/blood-transfusion/requests/${id}`);
  return data;
};

export const createTransfusionRequest = async (payload: {
  patientId: string;
  encounterId?: string;
  admissionId?: string;
  serviceId?: string;
  bloodGroup?: string;
  component: string;
  unitsRequested?: number;
  urgency?: string;
  indication: string;
}): Promise<TransfusionRequestDto> => {
  const { data } = await api.post("/blood-transfusion/requests", payload);
  return data;
};

export const recordBloodGroup = async (requestId: string, bloodGroup: string): Promise<TransfusionRequestDto> => {
  const { data } = await api.patch(`/blood-transfusion/requests/${requestId}/blood-group`, { bloodGroup });
  return data;
};

export const cancelTransfusionRequest = async (id: string): Promise<TransfusionRequestDto> => {
  const { data } = await api.patch(`/blood-transfusion/requests/${id}/cancel`);
  return data;
};

export const authorizeTransfusionRequest = async (id: string, notes?: string): Promise<TransfusionRequestDto> => {
  const { data } = await api.patch(`/blood-transfusion/requests/${id}/authorize`, { notes });
  return data;
};

// ─── Cross-matching ─────────────────────────────────────────────────────────

export const startCrossMatch = async (requestId: string, bloodUnitId: string): Promise<BloodCrossMatchDto> => {
  const { data } = await api.post(`/blood-transfusion/requests/${requestId}/cross-match`, { bloodUnitId });
  return data;
};

export const recordCrossMatchResult = async (crossMatchId: string, result: "COMPATIBLE" | "INCOMPATIBLE", notes?: string): Promise<BloodCrossMatchDto> => {
  const { data } = await api.patch(`/blood-transfusion/cross-matches/${crossMatchId}`, { result, notes });
  return data;
};

// ─── Administration ─────────────────────────────────────────────────────────

export const startTransfusion = async (requestId: string, payload: {
  bloodUnitId: string;
  witnessedById: string;
  patientIdConfirmed: boolean;
  unitNumberConfirmed: boolean;
  compatibilityConfirmed: boolean;
  preTransfusionVitals?: Record<string, unknown>;
}): Promise<TransfusionRecordDto> => {
  const { data } = await api.post(`/blood-transfusion/requests/${requestId}/administer`, payload);
  return data;
};

export const addMonitoringVitals = async (recordId: string, vitals: Record<string, unknown>): Promise<TransfusionRecordDto> => {
  const { data } = await api.patch(`/blood-transfusion/records/${recordId}/vitals`, { vitals });
  return data;
};

export const logReaction = async (recordId: string, payload: { severity: string; reactionDetails?: string; actionTaken?: string }): Promise<TransfusionRecordDto> => {
  const { data } = await api.patch(`/blood-transfusion/records/${recordId}/reaction`, payload);
  return data;
};

export const completeTransfusion = async (recordId: string): Promise<TransfusionRecordDto> => {
  const { data } = await api.patch(`/blood-transfusion/records/${recordId}/complete`);
  return data;
};
