import prisma from "./prisma";

// Single-hospital setting. Cloud will need an authenticated tenant context.
export async function getHospitalName(): Promise<string> {
  const row = await prisma.appSetting.findUnique({ where: { key: "HOSPITAL_NAME" } });
  return row?.value.trim() || process.env.HOSPITAL_NAME?.trim() || "Hospital name not configured";
}
export function mailDisplayName(value: string): string {
  return "=?UTF-8?B?" + Buffer.from(value.replace(/[\r\n]/g, " ").slice(0, 150), "utf8").toString("base64") + "?=";
}
