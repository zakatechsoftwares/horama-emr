export function calculateEDD(lmp: string | Date): Date {
  const edd = new Date(lmp);
  edd.setDate(edd.getDate() + 280); // Naegele's Rule: add 280 days (40 weeks)
  return edd;
}

export function calculateEGA(lmp: string | Date): string {
  const msPerDay = 1000 * 60 * 60 * 24;
  const days = Math.floor((new Date().getTime() - new Date(lmp).getTime()) / msPerDay);
  if (days < 0) return "0 weeks 0 days";
  const weeks = Math.floor(days / 7);
  const remainingDays = days % 7;
  return `${weeks} weeks ${remainingDays} days`;
}

export function calculateBMI(weightKg: number, heightCm: number): number {
  if (!weightKg || !heightCm) return 0;
  const heightM = heightCm / 100;
  return parseFloat((weightKg / (heightM * heightM)).toFixed(1));
}

export function calculateGestationalAgeDays(lmp: string | Date, visitDate: string | Date): number {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.floor((new Date(visitDate).getTime() - new Date(lmp).getTime()) / msPerDay);
}
