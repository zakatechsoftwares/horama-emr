// Build-time branding for the standalone single-hospital deployment.
// Cloud tenant-specific branding will require an authenticated tenant resolver.
const configuredName = process.env.NEXT_PUBLIC_HOSPITAL_NAME?.trim();
const configuredLogo = process.env.NEXT_PUBLIC_HOSPITAL_LOGO?.trim();
const requestedEdition = process.env.NEXT_PUBLIC_EMR_EDITION?.trim();
export const branding = {
  company: "Zakatech Software",
  product: "Zakatech EMR",
  hospital: configuredName || "Zakatech EMR",
  logo: configuredLogo && /^\/[a-zA-Z0-9_./-]+$/.test(configuredLogo) && !configuredLogo.startsWith("//") && !configuredLogo.includes("..") ? configuredLogo : "/zakatech-emr-mark.svg",
  edition: requestedEdition === "CLOUD" ? "Zakatech EMR Cloud" : requestedEdition === "ENTERPRISE" ? "Zakatech EMR Enterprise" : "Zakatech EMR",
  description: "Complete Hospital Management System",
};

// Never substitute a fictitious facility address or identity on clinical documents.
export function documentHospitalName(value?: string, forForm = false): string {
  return value?.trim() || configuredName || (forForm ? "" : "Hospital name not configured");
}
