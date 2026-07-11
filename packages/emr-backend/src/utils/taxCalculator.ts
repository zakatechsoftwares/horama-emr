/**
 * Utility to calculate PAYE tax according to the Nigeria Tax Administration Act 2025
 */

export function calculatePAYE2025(monthlyGross: number): number {
  if (monthlyGross <= 0) return 0;

  const annualGross = monthlyGross * 12;

  // Tax-free threshold
  if (annualGross <= 800_000) {
    return 0;
  }

  let remainingAnnual = annualGross;
  let annualTax = 0;

  // 1. First 800,000 @ 0%
  const firstBand = 800_000;
  if (remainingAnnual > firstBand) {
    remainingAnnual -= firstBand;
  } else {
    remainingAnnual = 0;
  }

  // 2. Next 2,200,000 @ 15%
  const secondBand = 2_200_000;
  if (remainingAnnual > 0) {
    const taxableInBand = Math.min(remainingAnnual, secondBand);
    annualTax += taxableInBand * 0.15;
    remainingAnnual -= taxableInBand;
  }

  // 3. Next 9,000,000 @ 18%
  const thirdBand = 9_000_000;
  if (remainingAnnual > 0) {
    const taxableInBand = Math.min(remainingAnnual, thirdBand);
    annualTax += taxableInBand * 0.18;
    remainingAnnual -= taxableInBand;
  }

  // 4. Next 13,000,000 @ 21%
  const fourthBand = 13_000_000;
  if (remainingAnnual > 0) {
    const taxableInBand = Math.min(remainingAnnual, fourthBand);
    annualTax += taxableInBand * 0.21;
    remainingAnnual -= taxableInBand;
  }

  // 5. Next 25,000,000 @ 23%
  const fifthBand = 25_000_000;
  if (remainingAnnual > 0) {
    const taxableInBand = Math.min(remainingAnnual, fifthBand);
    annualTax += taxableInBand * 0.23;
    remainingAnnual -= taxableInBand;
  }

  // 6. Above 50,000,000 @ 25% (i.e. remaining)
  if (remainingAnnual > 0) {
    annualTax += remainingAnnual * 0.25;
  }

  const monthlyTax = annualTax / 12;
  return Number(monthlyTax.toFixed(2));
}
