// Single source of truth for the drug-frequency dropdown, replacing what was
// previously duplicated inline across encounter/new, admissions/[id] (x2), and
// ConsultationOrders.tsx.
export const FREQUENCY_OPTIONS = [
  { value: "", label: "Select..." },
  { value: "STAT", label: "STAT (Once)" },
  { value: "OD", label: "OD (Daily)" },
  { value: "NOCTE", label: "Nocte (At night)" },
  { value: "BD", label: "BD (Twice daily)" },
  { value: "TDS", label: "TDS (Thrice daily)" },
  { value: "QDS", label: "QDS (Four times daily)" },
  { value: "PRN", label: "PRN (As needed)" },
];

export interface LoadingDoseStep {
  hour: string;
  doseQty: string;
  doseUnit: string;
  route: string;
}

export interface LoadingDoseRegimen {
  regimenGroupId: string;
  drugItemId: string;
  drugName: string;
  steps: LoadingDoseStep[];
  maintenance: {
    frequency: string;
    doseQty: string;
    doseUnit: string;
    durationQty: string;
    durationUnit: string;
    route: string;
  };
}

/**
 * Expands an in-progress loading-dose regimen (e.g. artesunate at 0h/12h/24h,
 * then continuing at a doctor-chosen frequency) into the flat PrescriptionLine-shaped
 * objects the backend expects — one line per administration time, sharing a
 * regimenGroupId. Each time-point (and the continuation dose) carries its own
 * route, since a real regimen can switch route partway (e.g. IV loading doses,
 * then an oral continuation). Rows with no dose entered are skipped (that's how a
 * doctor "removes" a step without deleting the whole regimen entry). Quantity for
 * each line reuses calculatePrescriptionQuantity unchanged: loading steps use
 * duration "1 dose" (an exact one-administration count); the continuation step
 * uses whatever frequency the doctor picked (same options as a regular,
 * non-loading-dose prescription), with a normal day/week duration.
 */
export function expandLoadingDoseRegimens(regimens: LoadingDoseRegimen[], pharmacyDrugs: any[]): any[] {
  const lines: any[] = [];
  for (const regimen of regimens) {
    const drug = pharmacyDrugs.find((d) => d.id === regimen.drugItemId);

    const sortedSteps = regimen.steps
      .filter((s) => s.doseQty)
      .slice()
      .sort((a, b) => parseFloat(a.hour || "0") - parseFloat(b.hour || "0"));

    for (const step of sortedSteps) {
      const dose = `${step.doseQty} ${step.doseUnit}`.trim();
      const frequency = `Loading dose — ${step.hour}h`;
      const duration = "1 dose";
      lines.push({
        drugItemId: regimen.drugItemId,
        drugName: regimen.drugName,
        route: step.route,
        dose,
        frequency,
        duration,
        quantity: calculatePrescriptionQuantity(dose, frequency, duration, drug?.strength, drug?.form),
        regimenGroupId: regimen.regimenGroupId,
        regimenStep: `${step.hour}h`,
      });
    }

    if (regimen.maintenance.doseQty && regimen.maintenance.frequency) {
      const dose = `${regimen.maintenance.doseQty} ${regimen.maintenance.doseUnit}`.trim();
      const frequency = regimen.maintenance.frequency;
      const duration = `${regimen.maintenance.durationQty} ${regimen.maintenance.durationUnit}`.trim();
      lines.push({
        drugItemId: regimen.drugItemId,
        drugName: regimen.drugName,
        route: regimen.maintenance.route,
        dose,
        frequency,
        duration,
        quantity: calculatePrescriptionQuantity(dose, frequency, duration, drug?.strength, drug?.form),
        regimenGroupId: regimen.regimenGroupId,
        regimenStep: "Maintenance",
      });
    }
  }
  return lines;
}

/**
 * Automatically calculates the quantity of a prescription line
 * based on the dose, frequency, and duration strings.
 */
export function calculatePrescriptionQuantity(dose: string, frequency: string, duration: string, drugStrength?: string, drugForm?: string): number {
  let doseMultiplier = 1;
  let freqMultiplier = 1;
  let durationDays = 1;

  // Helper to normalize weight-based units to mg for comparison
  const normalizeToMg = (amount: number, unit: string) => {
    if (unit === "g") return amount * 1000;
    if (unit === "mcg" || unit === "microgram") return amount / 1000;
    return amount;
  };

  // 1. Parse Dose
  const normDose = (dose || "").toLowerCase().trim();
  
  // Look for explicit unit counts like "2 tabs", "1 capsule", "3 sachet", etc.
  // Every unit offered in the dose-unit dropdown that represents a whole administrable
  // item (not a measured amount like mg/ml) must be listed here — anything missing
  // falls through to the "bare number" branch below, which caps at 10 and silently
  // discards larger doses (e.g. "12 bags" of IV fluid became a quantity of 1).
  const explicitUnitMatch = normDose.match(/(\d+(?:\.\d+)?)\s*(?:tab|tablet|cap|capsule|pill|unit|puff|vial|ampoule|sachet|bag)s?/i);
  
  if (explicitUnitMatch) {
    doseMultiplier = parseFloat(explicitUnitMatch[1]);
  } else {
    // Check if it's a strength format like mg, g, ml, iu, drops
    const strengthMatch = normDose.match(/^(\d+(?:\.\d+)?)\s*(mg|g|mcg|ml|l|%|iu|microgram|drop)s?/i);
    if (strengthMatch) {
      const prescribedAmount = parseFloat(strengthMatch[1]);
      const prescribedUnit = strengthMatch[2].toLowerCase();
      
      const isWeight = ["mg", "g", "mcg", "microgram"].includes(prescribedUnit);

      if (isWeight && drugStrength) {
        // Look for the weight in the drug's strength (e.g., "500mg" or "250mg/5ml")
        const drugStrMatch = drugStrength.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(mg|g|mcg|microgram)s?/i);
        if (drugStrMatch) {
          const formAmount = parseFloat(drugStrMatch[1]);
          const formUnit = drugStrMatch[2];
          
          const prescribedMg = normalizeToMg(prescribedAmount, prescribedUnit);
          const formMg = normalizeToMg(formAmount, formUnit);
          
          if (formMg > 0) {
            doseMultiplier = prescribedMg / formMg;
          }
        }
      } else if (prescribedUnit === "iu" && drugStrength) {
        const drugStrMatch = drugStrength.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(iu)s?/i);
        if (drugStrMatch) {
          const formAmount = parseFloat(drugStrMatch[1]);
          if (formAmount > 0) {
            doseMultiplier = prescribedAmount / formAmount;
          }
        }
      }
      // For liquids (ml, l, drop), we leave doseMultiplier = 1, and override final quantity later.
    } else {
      // Check if it starts with a number (e.g. "2 daily")
      const startNumberMatch = normDose.match(/^(\d+(?:\.\d+)?)/);
      if (startNumberMatch) {
        const numVal = parseFloat(startNumberMatch[1]);
        if (numVal <= 10) {
          doseMultiplier = numVal;
        }
      }
    }
  }

  // 2. Parse Frequency
  const normFreq = (frequency || "").toLowerCase().trim();
  if (normFreq.includes("tds") || normFreq.includes("tid") || normFreq.includes("8 hourly") || normFreq.includes("8h") || normFreq.includes("three times")) {
    freqMultiplier = 3;
  } else if (normFreq.includes("bd") || normFreq.includes("bid") || normFreq.includes("12 hourly") || normFreq.includes("12h") || normFreq.includes("twice")) {
    freqMultiplier = 2;
  } else if (normFreq.includes("qds") || normFreq.includes("qid") || normFreq.includes("6 hourly") || normFreq.includes("6h") || normFreq.includes("four times")) {
    freqMultiplier = 4;
  } else if (normFreq.includes("od") || normFreq.includes("qd") || normFreq.includes("daily") || normFreq.includes("once") || normFreq.includes("nocte") || normFreq.includes("mane") || normFreq.includes("24 hourly") || normFreq.includes("24h")) {
    freqMultiplier = 1;
  } else if (normFreq.includes("weekly") || normFreq.includes("once a week")) {
    freqMultiplier = 1 / 7;
  } else if (normFreq.includes("hourly") || normFreq.includes("1h")) {
    freqMultiplier = 24;
  } else if (normFreq.includes("2 hourly") || normFreq.includes("2h")) {
    freqMultiplier = 12;
  } else if (normFreq.includes("4 hourly") || normFreq.includes("4h")) {
    freqMultiplier = 6;
  } else {
    // If it contains a number like "3x" or "3 times"
    const timesMatch = normFreq.match(/(\d+)\s*(?:x|times)/i);
    if (timesMatch) {
      freqMultiplier = parseInt(timesMatch[1]);
    } else {
      freqMultiplier = 1;
    }
  }

  // 3. Parse Duration
  const normDur = (duration || "").toLowerCase().trim();

  // "X doses" is a total administration count, not a time span — frequency doesn't
  // multiply on top of it (e.g. "1 tablet, BD, 3 doses" means 3 tablets total, not 6).
  const doseCountMatch = normDur.match(/^(\d+(?:\.\d+)?)\s*dose/i);
  if (doseCountMatch) {
    freqMultiplier = 1;
    durationDays = parseFloat(doseCountMatch[1]);
  } else {
    const dayMatch = normDur.match(/^(\d+)\s*(?:day|night)s?/i);
    const weekMatch = normDur.match(/^(\d+)\s*(?:week)s?/i);
    const monthMatch = normDur.match(/^(\d+)\s*(?:month)s?/i);

    if (dayMatch) {
      durationDays = parseInt(dayMatch[1]);
    } else if (weekMatch) {
      durationDays = parseInt(weekMatch[1]) * 7;
    } else if (monthMatch) {
      durationDays = parseInt(monthMatch[1]) * 30;
    } else {
      // If it's just a number, assume days
      const justNum = normDur.match(/^(\d+)$/);
      if (justNum) {
        durationDays = parseInt(justNum[1]);
      } else {
        // Look for any number in the duration string
        const numberInDur = normDur.match(/(\d+)/);
        if (numberInDur) {
          durationDays = parseInt(numberInDur[1]);
          if (normDur.includes("week")) durationDays *= 7;
          else if (normDur.includes("month")) durationDays *= 30;
        } else {
          durationDays = 1;
        }
      }
    }
  }

  let qty = Math.ceil(doseMultiplier * freqMultiplier * durationDays);

  // 5. Override for Liquids, Drops, and Topicals
  if (drugForm) {
     const formNorm = drugForm.toUpperCase();
     if (["SYRUP", "SUSPENSION", "SOLUTION", "DROPS", "CREAM", "OINTMENT", "LOTION", "INHALER"].includes(formNorm)) {
        qty = 1;
     }
  } else {
     // Fallback if form is unknown but unit is clearly liquid/drop
     const strengthMatch = normDose.match(/^(\d+(?:\.\d+)?)\s*(ml|l|drop)s?/i);
     if (strengthMatch) {
        qty = 1;
     }
  }

  return qty > 0 ? qty : 1;
}

/**
 * Splits a combined dose string back into value (quantity) and unit components.
 * Example: "2 tabs" -> { doseQty: "2", doseUnit: "tabs" }
 *          "500mg" -> { doseQty: "500", doseUnit: "mg" }
 */
export function splitDose(dose: string): { doseQty: string; doseUnit: string } {
  const norm = (dose || "").trim();
  const match = norm.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (match) {
    return {
      doseQty: match[1],
      doseUnit: match[2] || "mg"
    };
  }
  return {
    doseQty: norm,
    doseUnit: "mg"
  };
}

/**
 * Splits a combined duration string back into value (quantity) and unit components.
 * Example: "5 days" -> { durationQty: "5", durationUnit: "days" }
 *          "2 weeks" -> { durationQty: "2", durationUnit: "weeks" }
 */
export function splitDuration(duration: string): { durationQty: string; durationUnit: string } {
  const norm = (duration || "").trim();
  const match = norm.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (match) {
    return {
      durationQty: match[1],
      durationUnit: match[2] || "days"
    };
  }
  return {
    durationQty: norm,
    durationUnit: "days"
  };
}
