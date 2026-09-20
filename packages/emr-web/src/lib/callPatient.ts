import { api } from "./api";

// Speaks a text-to-speech announcement through the current device's speakers
// (audible immediately if this page happens to be open on a waiting-room
// screen; otherwise it's just the caller's own confirmation) — best-effort,
// since not every browser/context supports the Web Speech API.
function announce(patientName: string, queueNumber?: number) {
  try {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const text = queueNumber
      ? `Now calling number ${queueNumber}, ${patientName}. Please proceed to the doctor's office.`
      : `Now calling ${patientName}. Please proceed to the doctor's office.`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  } catch {
    // Never let a speech-synthesis failure block the actual call action below.
  }
}

// Announces the patient locally and pages reception/nurses (POST /visits/:id/call)
// — they're the staff actually stationed near/in the waiting area, so they can
// relay or direct the patient even on devices with no speaker of their own.
export async function callPatient(visitId: string, patientName: string, queueNumber?: number): Promise<void> {
  announce(patientName, queueNumber);
  await api.post(`/visits/${visitId}/call`);
}
