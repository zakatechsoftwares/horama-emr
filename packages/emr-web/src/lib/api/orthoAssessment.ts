import { api } from "../api";

export interface RomEntry {
  joint: string;
  movement: string;
  degrees: number;
  side?: "LEFT" | "RIGHT";
}

export interface OrthoAssessment {
  id: string;
  encounterId: string;
  rangeOfMotionData: RomEntry[] | null;
  gaitDescription: string | null;
  jointStabilityFindings: string | null;
  specialTestsPerformed: string | null;
  findingsNotes: string | null;
  recordedAt: string;
}

export const getOrthoAssessment = async (encounterId: string): Promise<OrthoAssessment | null> => {
  try {
    const { data } = await api.get(`/ortho-assessments/${encounterId}`);
    return data;
  } catch (err: any) {
    if (err?.response?.status === 404) return null;
    throw err;
  }
};

export const saveOrthoAssessment = async (payload: {
  encounterId: string; rangeOfMotionData?: RomEntry[]; gaitDescription?: string;
  jointStabilityFindings?: string; specialTestsPerformed?: string; findingsNotes?: string;
}): Promise<OrthoAssessment> => {
  const { data } = await api.post("/ortho-assessments", payload);
  return data;
};
