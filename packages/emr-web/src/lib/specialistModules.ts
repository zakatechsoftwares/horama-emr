// Build-time opt-in for isolated single-tenant integration testing only.
// Must match the backend setting; not an authorization boundary.
export const specialistModulesEnabled = process.env.NEXT_PUBLIC_ENABLE_SPECIALIST_MODULES === "true";
