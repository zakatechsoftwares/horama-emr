import { api } from "@/lib/api";

export interface ProcedureConsent {
  id: string;
  patientId: string;
  admissionId?: string;
  encounterId?: string;
  procedureName: string;
  procedureDetails: string;
  risksAndComplications: string;
  alternatives?: string;
  patientName: string;
  relationship?: string;
  witnessName?: string;
  consentGiven: boolean;
  consentDate: string;
  captureMethod: "DIGITAL_SIGNATURE" | "BIOMETRIC_THUMB" | "UNSIGNED";
  signatureImage?: string;
  thumbprintImage?: string;
  witnessSignatureImage?: string;
  anaesthesiaTypes: string[];
  createdById: string;
  createdAt: string;
  createdBy?: { firstName: string; lastName: string };
  patient?: { firstName: string; lastName: string; hospitalNumber: string; dob?: string; gender?: string };
}

export const consentApi = {
  getForPatient: (patientId: string) =>
    api.get<ProcedureConsent[]>(`/consents/patient/${patientId}`).then((r) => r.data),

  getForAdmission: (admissionId: string) =>
    api.get<ProcedureConsent[]>(`/consents/admission/${admissionId}`).then((r) => r.data),

  getOne: (id: string) =>
    api.get<ProcedureConsent>(`/consents/${id}`).then((r) => r.data),

  create: (data: Partial<ProcedureConsent>) =>
    api.post<ProcedureConsent>("/consents", data).then((r) => r.data),

  update: (id: string, data: Partial<ProcedureConsent>) =>
    api.patch<ProcedureConsent>(`/consents/${id}`, data).then((r) => r.data),
};
