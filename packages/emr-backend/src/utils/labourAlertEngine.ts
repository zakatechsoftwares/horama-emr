export interface AlertResult {
  alertCode: string;
  alertDescription: string;
  parameter: string;
  observedValue: string;
  alertThreshold: string;
}

const LAG_TIME_HOURS: Record<number, number> = {
  5: 6,
  6: 5,
  7: 3,
  8: 2.5,
  9: 2,
};

export const evaluateAlerts = (
  observation: any,
  pastObservations: any[] = [],
  activeLaborDiagnosisTime?: Date | null
): AlertResult[] => {
  const alerts: AlertResult[] = [];

  // Fetal Heart Rate
  if (observation.fhrBaseline !== null && observation.fhrBaseline !== undefined) {
    if (observation.fhrBaseline < 110) {
      alerts.push({
        alertCode: 'FHR_LOW',
        alertDescription: 'Fetal Heart Rate is critically low (< 110 bpm)',
        parameter: 'fhrBaseline',
        observedValue: `${observation.fhrBaseline} bpm`,
        alertThreshold: '< 110 bpm',
      });
    } else if (observation.fhrBaseline >= 160) {
      alerts.push({
        alertCode: 'FHR_HIGH',
        alertDescription: 'Fetal Heart Rate is critically high (≥ 160 bpm)',
        parameter: 'fhrBaseline',
        observedValue: `${observation.fhrBaseline} bpm`,
        alertThreshold: '≥ 160 bpm',
      });
    }
  }

  // FHR Decelerations
  if (observation.fhrDeceleration === 'L') {
    alerts.push({
      alertCode: 'FHR_DECEL_LATE',
      alertDescription: 'Late FHR decelerations detected',
      parameter: 'fhrDeceleration',
      observedValue: 'Late (L)',
      alertThreshold: 'Late (L)',
    });
  }

  // Amniotic Fluid
  if (observation.amnioticFluid === 'M+++' || observation.amnioticFluid === 'M') {
    // Note: handling if UI sends M+++ directly or we check meconium grade separately.
    // Based on spec, it's M+++ for alert.
    alerts.push({
      alertCode: 'FLUID_MECONIUM',
      alertDescription: 'Thick meconium-stained amniotic fluid',
      parameter: 'amnioticFluid',
      observedValue: 'M+++',
      alertThreshold: 'M+++',
    });
  } else if (observation.amnioticFluid === 'B') {
    alerts.push({
      alertCode: 'FLUID_BLOOD',
      alertDescription: 'Blood-stained amniotic fluid',
      parameter: 'amnioticFluid',
      observedValue: 'Blood (B)',
      alertThreshold: 'Blood (B)',
    });
  }

  // Fetal Position
  if (observation.fetalPosition === 'P') {
    alerts.push({
      alertCode: 'POSITION_POSTER',
      alertDescription: 'Posterior fetal position detected',
      parameter: 'fetalPosition',
      observedValue: 'Posterior (P)',
      alertThreshold: 'P',
    });
  } else if (observation.fetalPosition === 'T') {
    alerts.push({
      alertCode: 'POSITION_TRANS',
      alertDescription: 'Transverse fetal position detected',
      parameter: 'fetalPosition',
      observedValue: 'Transverse (T)',
      alertThreshold: 'T',
    });
  }

  // Caput
  if (observation.caput === '+++') {
    alerts.push({
      alertCode: 'CAPUT_SEVERE',
      alertDescription: 'Severe caput (+++)',
      parameter: 'caput',
      observedValue: '+++',
      alertThreshold: '+++',
    });
  }

  // Moulding
  if (observation.moulding === '+++') {
    alerts.push({
      alertCode: 'MOULDING_SEVERE',
      alertDescription: 'Severe moulding (+++)',
      parameter: 'moulding',
      observedValue: '+++',
      alertThreshold: '+++',
    });
  }

  // Contractions Frequency
  if (observation.contractionsPer10Min !== null && observation.contractionsPer10Min !== undefined) {
    if (observation.contractionsPer10Min <= 2) {
      alerts.push({
        alertCode: 'CONTRACTION_LOW',
        alertDescription: 'Low uterine activity (≤ 2 contractions in 10 min)',
        parameter: 'contractionsPer10Min',
        observedValue: `${observation.contractionsPer10Min}`,
        alertThreshold: '≤ 2',
      });
    } else if (observation.contractionsPer10Min > 5) {
      alerts.push({
        alertCode: 'CONTRACTION_HIGH',
        alertDescription: 'Uterine hyperstimulation (> 5 contractions in 10 min)',
        parameter: 'contractionsPer10Min',
        observedValue: `${observation.contractionsPer10Min}`,
        alertThreshold: '> 5',
      });
    }
  }

  // Contraction Duration
  if (observation.contractionDurationSec !== null && observation.contractionDurationSec !== undefined) {
    if (observation.contractionDurationSec < 20) {
      alerts.push({
        alertCode: 'CONTRACTION_SHORT',
        alertDescription: 'Short contractions (< 20 seconds)',
        parameter: 'contractionDurationSec',
        observedValue: `${observation.contractionDurationSec}s`,
        alertThreshold: '< 20s',
      });
    } else if (observation.contractionDurationSec > 60) {
      alerts.push({
        alertCode: 'CONTRACTION_LONG',
        alertDescription: 'Prolonged contractions (> 60 seconds)',
        parameter: 'contractionDurationSec',
        observedValue: `${observation.contractionDurationSec}s`,
        alertThreshold: '> 60s',
      });
    }
  }

  // Maternal Pulse
  if (observation.pulseBpm !== null && observation.pulseBpm !== undefined) {
    if (observation.pulseBpm < 60) {
      alerts.push({
        alertCode: 'PULSE_LOW',
        alertDescription: 'Maternal bradycardia (< 60 bpm)',
        parameter: 'pulseBpm',
        observedValue: `${observation.pulseBpm} bpm`,
        alertThreshold: '< 60 bpm',
      });
    } else if (observation.pulseBpm >= 120) {
      alerts.push({
        alertCode: 'PULSE_HIGH',
        alertDescription: 'Maternal tachycardia (≥ 120 bpm)',
        parameter: 'pulseBpm',
        observedValue: `${observation.pulseBpm} bpm`,
        alertThreshold: '≥ 120 bpm',
      });
    }
  }

  // Maternal Blood Pressure
  if (observation.systolicBp !== null && observation.systolicBp !== undefined) {
    if (observation.systolicBp < 80) {
      alerts.push({
        alertCode: 'SBP_LOW',
        alertDescription: 'Maternal hypotension (Systolic < 80 mmHg)',
        parameter: 'systolicBp',
        observedValue: `${observation.systolicBp} mmHg`,
        alertThreshold: '< 80 mmHg',
      });
    } else if (observation.systolicBp >= 140) {
      alerts.push({
        alertCode: 'SBP_HIGH',
        alertDescription: 'Maternal hypertension (Systolic ≥ 140 mmHg)',
        parameter: 'systolicBp',
        observedValue: `${observation.systolicBp} mmHg`,
        alertThreshold: '≥ 140 mmHg',
      });
    }
  }

  if (observation.diastolicBp !== null && observation.diastolicBp !== undefined) {
    if (observation.diastolicBp >= 90) {
      alerts.push({
        alertCode: 'DBP_HIGH',
        alertDescription: 'Maternal hypertension (Diastolic ≥ 90 mmHg)',
        parameter: 'diastolicBp',
        observedValue: `${observation.diastolicBp} mmHg`,
        alertThreshold: '≥ 90 mmHg',
      });
    }
  }

  // Maternal Temperature
  if (observation.temperatureC !== null && observation.temperatureC !== undefined) {
    if (observation.temperatureC < 35.0) {
      alerts.push({
        alertCode: 'TEMP_LOW',
        alertDescription: 'Maternal hypothermia (< 35.0°C)',
        parameter: 'temperatureC',
        observedValue: `${observation.temperatureC}°C`,
        alertThreshold: '< 35.0°C',
      });
    } else if (observation.temperatureC >= 37.5) {
      alerts.push({
        alertCode: 'TEMP_HIGH',
        alertDescription: 'Maternal pyrexia (≥ 37.5°C)',
        parameter: 'temperatureC',
        observedValue: `${observation.temperatureC}°C`,
        alertThreshold: '≥ 37.5°C',
      });
    }
  }

  // Urine
  if (observation.urineProtein === '++' || observation.urineProtein === '+++') {
    alerts.push({
      alertCode: 'URINE_PROTEIN',
      alertDescription: `Proteinuria (${observation.urineProtein})`,
      parameter: 'urineProtein',
      observedValue: observation.urineProtein,
      alertThreshold: '++',
    });
  }

  if (observation.urineAcetone === '++' || observation.urineAcetone === '+++') {
    alerts.push({
      alertCode: 'URINE_ACETONE',
      alertDescription: `Ketonuria (${observation.urineAcetone})`,
      parameter: 'urineAcetone',
      observedValue: observation.urineAcetone,
      alertThreshold: '++',
    });
  }

  // Posture
  if (observation.posture === 'SP') {
    alerts.push({
      alertCode: 'POSTURE_SUPINE', 
      alertDescription: 'Supine posture noted',
      parameter: 'posture',
      observedValue: 'SP',
      alertThreshold: 'SP',
    });
  }

  // Cervical Lag Time Logic
  if (observation.cervicalDilatationCm !== null && observation.cervicalDilatationCm !== undefined) {
    const currentDilatation = observation.cervicalDilatationCm;
    const lagLimit = LAG_TIME_HOURS[currentDilatation];

    if (lagLimit && activeLaborDiagnosisTime) {
      const allObs = [...pastObservations, observation];
      // Find the first time this dilatation was recorded
      const firstAtThisDilatation = allObs
        .filter(o => o.cervicalDilatationCm === currentDilatation)
        .sort((a, b) => new Date(a.observationTime).getTime() - new Date(b.observationTime).getTime())[0];

      if (firstAtThisDilatation) {
        const hoursAtThisDilatation = (
          new Date(observation.observationTime).getTime() - new Date(firstAtThisDilatation.observationTime).getTime()
        ) / (1000 * 60 * 60);

        if (hoursAtThisDilatation >= lagLimit) {
          alerts.push({
            alertCode: 'CERVIX_NO_PROGRESS',
            alertDescription: `No progress from ${currentDilatation}cm for ${hoursAtThisDilatation.toFixed(1)} hours. Lag time exceeded.`,
            parameter: 'cervicalDilatationCm',
            observedValue: `${hoursAtThisDilatation.toFixed(1)}h`,
            alertThreshold: `≥ ${lagLimit}h`,
          });
        }
      }
    }
  }

  // Labour exceeds 12h
  if (activeLaborDiagnosisTime) {
    const hoursSinceActiveLabour = (new Date(observation.observationTime).getTime() - new Date(activeLaborDiagnosisTime).getTime()) / (1000 * 60 * 60);
    if (hoursSinceActiveLabour >= 12 && observation.hourNumber >= 12) {
      alerts.push({
        alertCode: 'LABOUR_12H',
        alertDescription: 'Labour exceeds 12 hours. Start new Labour Care Guide.',
        parameter: 'hourNumber',
        observedValue: '12',
        alertThreshold: '12',
      });
    }
  }

  return alerts;
};
