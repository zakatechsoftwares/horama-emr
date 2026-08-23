// Shared Web Audio API chime used for repeating queue-arrival alerts (TopBar) and
// any page-local alert that still wants a beep. One AudioContext is reused across
// calls so `unlockAudioAlert()` (called from a real user gesture) can resume it
// once and have every later `playAlertTone()` benefit from the unlock.
let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContextCtor) return null;
  if (!sharedAudioContext) {
    sharedAudioContext = new AudioContextCtor();
  }
  return sharedAudioContext;
}

// Call once from a real user gesture (e.g. first click anywhere in the document) —
// browsers block audio started before any interaction, so this resumes the shared
// context while it's still allowed to.
export function unlockAudioAlert() {
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
}

export function playAlertTone() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime); // High pitch A5
    gain.gain.setValueAtTime(0.1, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => osc.stop(), 400);
  } catch (e) {}
}
