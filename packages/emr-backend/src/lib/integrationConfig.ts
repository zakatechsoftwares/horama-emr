// Single-deployment integration configuration. No secrets are exposed here.
export function dicomConfig(env: NodeJS.ProcessEnv = process.env) {
  const aeTitle = env.DICOM_AE_TITLE?.trim() || "ZAKATECH_EMR";
  if (!/^[A-Za-z0-9_ -]{1,16}$/.test(aeTitle)) throw new Error("DICOM_AE_TITLE must contain 1-16 supported ASCII characters");
  const rawPort = env.DICOM_PORT?.trim() || "11112";
  if (!/^\d+$/.test(rawPort)) throw new Error("Invalid DICOM_PORT");
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("DICOM_PORT must be between 1024 and 65535");
  return { aeTitle, port };
}
export function moniepointAccountName(customerName: string, env: NodeJS.ProcessEnv = process.env) {
  const prefix = env.MONIEPOINT_ACCOUNT_NAME_PREFIX?.trim();
  if (!prefix || /[\r\n]/.test(prefix)) throw new Error("Configure MONIEPOINT_ACCOUNT_NAME_PREFIX for this merchant");
  const customer = customerName.trim();
  if (!customer || /[\r\n]/.test(customer)) throw new Error("Invalid customer name");
  return prefix + " - " + customer;
}
export function moniepointWalletAccount(env: NodeJS.ProcessEnv = process.env) {
  const value = env.MONIEPOINT_WALLET_ACCOUNT?.trim();
  if (!value || !/^\d{10}$/.test(value) || value === "1234567890") throw new Error("Configure the actual MONIEPOINT_WALLET_ACCOUNT");
  return value;
}
export function assertExternalPaymentsAllowed(env: NodeJS.ProcessEnv = process.env) {
  if (env.STAGING_MODE === "true" || env.EMR_DISPOSABLE_CI === "true") throw new Error("External payment provider disabled in disposable or staging environment");
}
