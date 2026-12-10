// Fail closed: opt in only on explicitly single-tenant test deployments.
export function specialistModulesEnabled(): boolean {
  return process.env.ENABLE_SPECIALIST_MODULES === "true" && process.env.DEPLOYMENT_MODE === "SINGLE_TENANT";
}
