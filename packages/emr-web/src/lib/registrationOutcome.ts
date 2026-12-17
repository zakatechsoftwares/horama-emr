export function visitMessage(status: unknown) {
  if (status === "WAITING_PAYMENT") return "Please collect the registration fee at the cashier.";
  if (status === "WAITING_TRIAGE") return "The patient is in the triage queue.";
  return "Check the reception queue for the current visit status.";
}

export function registrationLabel(name: string, price: number) {
  return name === "Self-service sign-up" && Number(price) === 0 ? "Patient registration" : name;
}
