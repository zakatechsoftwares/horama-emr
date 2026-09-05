import { api } from "../api";

export interface ImplantItem {
  id: string;
  sku: string | null;
  name: string;
  category: string | null;
  manufacturer: string | null;
  unit: string;
  minimumStock: number;
  sellingPrice: string | null;
  isActive: boolean;
  stock: { quantity: number } | null;
}

export interface ImplantUsageRecord {
  id: string;
  implantItemId: string;
  theaterCaseId: string;
  patientId: string;
  quantity: number;
  lotNumber: string | null;
  serialNumber: string | null;
  size: string | null;
  notes: string | null;
  createdAt: string;
  implantItem: ImplantItem;
}

export interface ImplantStockAlert {
  id: string;
  implantItemId: string;
  alertType: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  implantItem: ImplantItem;
}

export const getImplantItems = async (activeOnly = false): Promise<ImplantItem[]> => {
  const { data } = await api.get("/implants/items", { params: activeOnly ? { activeOnly: "true" } : undefined });
  return data;
};

export const createImplantItem = async (payload: {
  sku?: string; name: string; category?: string; manufacturer?: string; unit: string;
  minimumStock?: number; sellingPrice?: number;
}): Promise<ImplantItem> => {
  const { data } = await api.post("/implants/items", payload);
  return data;
};

export const updateImplantItem = async (id: string, payload: Partial<{
  name: string; category: string; manufacturer: string; unit: string;
  minimumStock: number; sellingPrice: number; isActive: boolean;
}>): Promise<ImplantItem> => {
  const { data } = await api.patch(`/implants/items/${id}`, payload);
  return data;
};

export const getImplantStock = async (): Promise<ImplantItem[]> => {
  const { data } = await api.get("/implants/stock");
  return data;
};

export const receiveImplantStock = async (payload: {
  implantItemId: string; quantity: number; batchNumber?: string; expiryDate?: string;
  unitCost?: number; supplier?: string; notes?: string;
}) => {
  const { data } = await api.post("/implants/receipts", payload);
  return data;
};

export const logImplantUsage = async (payload: {
  implantItemId: string; theaterCaseId: string; patientId: string; quantity?: number;
  lotNumber?: string; serialNumber?: string; size?: string; notes?: string;
}): Promise<ImplantUsageRecord> => {
  const { data } = await api.post("/implants/usage", payload);
  return data;
};

export const getCaseImplantUsage = async (theaterCaseId: string): Promise<ImplantUsageRecord[]> => {
  const { data } = await api.get(`/implants/usage/case/${theaterCaseId}`);
  return data;
};

export const getPatientImplantHistory = async (patientId: string): Promise<ImplantUsageRecord[]> => {
  const { data } = await api.get(`/implants/usage/patient/${patientId}`);
  return data;
};

export const getImplantAlerts = async (): Promise<ImplantStockAlert[]> => {
  const { data } = await api.get("/implants/alerts");
  return data;
};
