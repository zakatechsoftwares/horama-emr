import { api } from "./api";

// getVoices() is often empty on first call — most browsers only populate the
// list asynchronously, firing "voiceschanged" once it's ready (Chrome), while
// others (Safari) already have it synchronously. Resolves with whatever's
// available, waiting briefly for the event if the list starts out empty.
function getVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const existing = window.speechSynthesis.getVoices();
    if (existing.length > 0) return resolve(existing);
    const onChange = () => {
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener("voiceschanged", onChange);
    // Some browsers never fire voiceschanged if there's truly nothing to load —
    // don't wait forever.
    setTimeout(() => {
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
      resolve(window.speechSynthesis.getVoices());
    }, 1000);
  });
}

// Prefers an actual Nigerian English voice (lang "en-NG", offered by Chrome's
// Google TTS on many platforms) when the device has one installed; falls back
// to any other Nigerian/West African-labelled voice, then to whatever the
// browser resolves for the en-NG lang tag on its own once utterance.lang is set.
function pickNigerianVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const byLang = voices.find((v) => v.lang?.toLowerCase() === "en-ng");
  if (byLang) return byLang;
  const byName = voices.find((v) => /nigeria|naija/i.test(v.name));
  return byName || null;
}

// Speaks a text-to-speech announcement, in a Nigerian accent where the device
// has one, through the current device's speakers (audible immediately if this
// page happens to be open on a waiting-room screen; otherwise it's just the
// caller's own confirmation) — best-effort, since not every browser/context
// supports the Web Speech API.
async function announce(patientName: string, queueNumber?: number) {
  try {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const text = queueNumber
      ? `Now calling number ${queueNumber}, ${patientName}. Please proceed to the doctor's office.`
      : `Now calling ${patientName}. Please proceed to the doctor's office.`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-NG";
    utterance.rate = 0.95;
    const voice = pickNigerianVoice(await getVoices());
    if (voice) utterance.voice = voice;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  } catch {
    // Never let a speech-synthesis failure block the actual call action below.
  }
}

// Announces the patient locally and pages reception/nurses (POST /visits/:id/call)
// — they're the staff actually stationed near/in the waiting area, so they can
// relay or direct the patient even on devices with no speaker of their own.
// The two run concurrently — voice lookup can take up to ~1s and must never
// delay reception/nurses actually being paged.
export async function callPatient(visitId: string, patientName: string, queueNumber?: number): Promise<void> {
  await Promise.all([announce(patientName, queueNumber), api.post(`/visits/${visitId}/call`)]);
}
