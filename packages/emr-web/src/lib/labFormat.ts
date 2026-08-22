const SUPERSCRIPT_DIGITS: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "-": "⁻", "+": "⁺",
};

/**
 * Converts caret-notation exponents (10^9, 2^-3) into Unicode superscript
 * characters (10⁹, 2⁻³) for display. Lab reference ranges and result values
 * routinely need this (cell counts, dilution titres) but there's no practical
 * way to type a real superscript character on a keyboard, so entry stays as
 * plain "^9" and this only runs where the value is being shown, not typed.
 */
export function formatExponents(text: string | null | undefined): string {
  if (!text) return text ?? "";
  return text.replace(/\^(-?\d+)/g, (_, exponent: string) =>
    [...exponent].map((ch) => SUPERSCRIPT_DIGITS[ch] ?? ch).join("")
  );
}
