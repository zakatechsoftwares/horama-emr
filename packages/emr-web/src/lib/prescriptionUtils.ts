/**
 * Automatically calculates the quantity of a prescription line
 * based on the dose, frequency, and duration strings.
 */
export function calculatePrescriptionQuantity(dose: string, frequency: string, duration: string): number {
  let doseMultiplier = 1;
  let freqMultiplier = 1;
  let durationDays = 1;

  // 1. Parse Dose
  const normDose = (dose || "").toLowerCase().trim();
  
  // Look for explicit unit counts like "2 tabs", "1 capsule", "3 sachet", etc.
  const explicitUnitMatch = normDose.match(/(\d+(?:\.\d+)?)\s*(?:tab|tablet|cap|capsule|pill|unit|puff|drop|vial|ampoule|sachet)s?/i);
  
  if (explicitUnitMatch) {
    doseMultiplier = parseFloat(explicitUnitMatch[1]);
  } else {
    // If it's just a number, e.g. "2" or "1.5"
    const justNumberMatch = normDose.match(/^(\d+(?:\.\d+)?)$/);
    if (justNumberMatch) {
      doseMultiplier = parseFloat(justNumberMatch[1]);
    } else {
      // If it's a strength like "500mg" or "1g" or "10ml", default to 1 unit.
      const strengthMatch = normDose.match(/^(\d+(?:\.\d+)?)\s*(?:mg|g|mcg|ml|l|%|iu|microgram)s?/i);
      if (strengthMatch) {
        doseMultiplier = 1;
      } else {
        // Check if it starts with a number (e.g. "2 daily")
        const startNumberMatch = normDose.match(/^(\d+(?:\.\d+)?)/);
        if (startNumberMatch) {
          const numVal = parseFloat(startNumberMatch[1]);
          if (numVal <= 10) {
            doseMultiplier = numVal;
          } else {
            doseMultiplier = 1;
          }
        } else {
          doseMultiplier = 1;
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

  const qty = Math.ceil(doseMultiplier * freqMultiplier * durationDays);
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
