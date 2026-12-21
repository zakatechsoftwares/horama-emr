// Sample Specialist Hospital only: the server keeps just a DEMO_ONLY marker, never a fingerprint.
// So that testers can see the scan on the printed consent, the image is kept in this browser tab's
// sessionStorage (cleared when the tab closes; copied to the print tab the consent form opens).
const PREFIX = "horama.demoThumbprint:";

export function saveDemoThumbprint(consentId: string, dataUrl: string) {
  try { sessionStorage.setItem(PREFIX + consentId, dataUrl); } catch { /* storage full or blocked: printout shows the marker */ }
}

export function demoThumbprint(consentId: string): string | null {
  try {
    const v = sessionStorage.getItem(PREFIX + consentId);
    return v && /^data:image\/(?:png|bmp);base64,/.test(v) ? v : null;
  } catch { return null; }
}
