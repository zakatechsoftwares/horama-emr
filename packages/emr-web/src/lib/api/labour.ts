import { LabourRecordDto, LabourObservationDto, LabourDeliveryOutcomeDto } from "@emr/shared";
import { api } from "../api";

export const getActiveLabourRecords = async (): Promise<any[]> => {
  const { data } = await api.get("/labour/active");
  return data;
};

export const getLabourRecordsByPatient = async (patientId: string): Promise<LabourRecordDto[]> => {
  const { data } = await api.get(`/labour/records/patient/${patientId}`);
  return data;
};

export const getLabourRecordById = async (id: string): Promise<any> => {
  const { data } = await api.get(`/labour/records/${id}`);
  return data;
};

export const createLabourRecord = async (payload: Partial<LabourRecordDto>): Promise<LabourRecordDto> => {
  const { data } = await api.post("/labour/records", payload);
  return data;
};

export const updateLabourRecord = async (id: string, payload: Partial<LabourRecordDto>): Promise<LabourRecordDto> => {
  const { data } = await api.put(`/labour/records/${id}`, payload);
  return data;
};

export const addObservation = async (labourId: string, payload: Partial<LabourObservationDto>): Promise<{ observation: LabourObservationDto, alerts: any[] }> => {
  const { data } = await api.post(`/labour/records/${labourId}/observations`, payload);
  return data;
};

export const actionAlert = async (observationId: string, payload: { actionTaken?: string, notes?: string, escalatedToDoctor?: boolean }): Promise<LabourObservationDto> => {
  const { data } = await api.post(`/labour/alerts/${observationId}/action`, payload);
  return data;
};

export const recordDelivery = async (payload: Partial<LabourDeliveryOutcomeDto> & { motherLastName?: string }): Promise<LabourDeliveryOutcomeDto> => {
  const { data } = await api.post("/labour/delivery", payload);
  return data;
};

export const startNewGuide = async (labourId: string): Promise<LabourRecordDto> => {
  const { data } = await api.post(`/labour/records/${labourId}/new-guide`);
  return data;
};
