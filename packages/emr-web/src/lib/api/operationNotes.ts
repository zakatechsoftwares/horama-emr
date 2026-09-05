import { api } from "../api";

export interface OperationNoteImage {
  id: string;
  fileUrl: string;
  mimeType: string;
  caption: string | null;
  createdAt: string;
  uploadedBy: { firstName: string; lastName: string };
}

export const uploadOperationNoteImage = async (
  operationNoteId: string,
  payload: { base64Data: string; mimeType: string; filename: string; caption?: string }
): Promise<OperationNoteImage> => {
  const { data } = await api.post(`/operation-notes/${operationNoteId}/images`, payload);
  return data;
};

export const deleteOperationNoteImage = async (operationNoteId: string, imageId: string): Promise<void> => {
  await api.delete(`/operation-notes/${operationNoteId}/images/${imageId}`);
};
