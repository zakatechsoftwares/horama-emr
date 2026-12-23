/**
 * Horama Specialist Hospital letter-headed paper, used at the top and bottom of every printed
 * document: colour logo, name with RC number and tagline, blue top band with stripes; footer band
 * with address, phone and e-mail, and the green ribbon. Matches the hospital's printed letterhead.
 */
import React from "react";

export const HORAMA = {
  name: "HORAMA SPECIALIST HOSPITAL LTD",
  rc: "RC: 971722",
  tagline: "...quality healthcare for healthier tomorrow",
  address: ["Rabeh Road, Off Lagos Street,", "GRA Maiduguri, Borno State"],
  phone: "0808-925-0891",
  email: "horamaspecs@gmail.com",
};

const BLUE = "#5b6ea9";
const BAND = "#a8c5d3";
const COPPER = "#c47a5c";
const SERIF = "'Book Antiqua', Palatino, 'Palatino Linotype', Georgia, serif";

/** Top of the letterhead. Put the document's own title under it. */
export function LetterheadHeader({ compact = false }: { compact?: boolean }) {
  const logo = compact ? 64 : 84;
  return (
    <div style={{ position: "relative", paddingTop: 14, marginBottom: compact ? 10 : 16, WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
      {/* blue band with diagonal stripes, top right */}
      <svg aria-hidden width="100%" height="16" style={{ position: "absolute", top: 0, left: 0 }} preserveAspectRatio="none" viewBox="0 0 1000 16">
        <rect x="0" y="0" width="1000" height="16" fill="none" />
        {Array.from({ length: 9 }).map((_, i) => (
          <polygon key={i} points={`${330 + i * 9},16 ${337 + i * 9},16 ${347 + i * 9},0 ${340 + i * 9},0`} fill={BAND} opacity={0.35 + i * 0.07} />
        ))}
        <polygon points="430,16 1000,16 1000,0 440,0" fill={BAND} />
      </svg>
      <div style={{ display: "flex", alignItems: "center", gap: 14, paddingTop: 6 }}>
        <img src="/logo-colour.png" alt="Horama Specialist Hospital" width={logo} height={logo} style={{ objectFit: "contain", flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          {/* Drawn as SVG so the name is tall and narrow, on one line, whatever fonts the computer has. */}
          <svg viewBox="0 0 640 48" width={compact ? 470 : 600} style={{ display: "block", maxWidth: "100%", height: "auto" }} role="img" aria-label={`${HORAMA.name} ${HORAMA.rc}`}>
            <text x="0" y="40" textLength="540" lengthAdjust="spacingAndGlyphs" fill={BLUE}
              style={{ fontFamily: "'Arial Narrow', 'Roboto Condensed', Arial, Helvetica, sans-serif", fontWeight: 900, fontSize: 44 }}>{HORAMA.name}</text>
            <text x="548" y="40" fill="#b05a4f" style={{ fontFamily: SERIF, fontSize: 13 }}>{HORAMA.rc}</text>
          </svg>
          <div style={{ fontFamily: "'Brush Script MT', 'Segoe Script', 'Lucida Handwriting', cursive", fontStyle: "italic", fontSize: compact ? "1.05rem" : "1.3rem", color: "#c0675a", marginTop: 2, paddingLeft: "11%" }}>{HORAMA.tagline}</div>
        </div>
      </div>
    </div>
  );
}

/** Bottom of the letterhead: address, phone, e-mail and the green ribbon. */
export function LetterheadFooter() {
  const icon = (d: React.ReactNode) => (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden style={{ display: "block", margin: "0 auto 3px" }}>
      <circle cx="13" cy="13" r="12" fill="none" stroke={COPPER} strokeWidth="2" />
      <circle cx="13" cy="13" r="9" fill={COPPER} />
      <g fill="none" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">{d}</g>
    </svg>
  );
  return (
    <div className="horama-letterhead-footer" style={{ position: "relative", marginTop: "auto", paddingTop: 24, breakInside: "avoid", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact", fontFamily: SERIF }}>
      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr 1.3fr 0.7fr", alignItems: "end", position: "relative", zIndex: 1, padding: "0 8px" }}>
        <div>{icon(<><path d="M13 19s-4-4.2-4-7.2a4 4 0 0 1 8 0c0 3-4 7.2-4 7.2z" /><circle cx="13" cy="11.8" r="1.3" /></>)}</div>
        <div>{icon(<><rect x="10" y="7.5" width="6" height="11" rx="1.2" /><path d="M12.4 16.4h1.2" /></>)}</div>
        <div>{icon(<><rect x="8.5" y="9.5" width="9" height="7" rx="0.8" /><path d="M8.8 10l4.2 3.3 4.2-3.3" /></>)}</div>
        <div />
      </div>
      <div style={{ position: "relative", background: BAND, padding: "6px 8px 7px", display: "grid", gridTemplateColumns: "1.3fr 1fr 1.3fr 0.7fr", fontSize: "0.72rem", color: "#2b3a4a", fontWeight: 600, lineHeight: 1.3 }}>
        <div>{HORAMA.address[0]}<br />{HORAMA.address[1]}</div>
        <div style={{ textAlign: "center" }}>{HORAMA.phone}</div>
        <div style={{ textAlign: "center" }}>{HORAMA.email}</div>
        <div />
        {/* green ribbon, bottom right */}
        <svg aria-hidden viewBox="0 0 160 60" width="150" height="56" style={{ position: "absolute", right: 0, bottom: -8 }}>
          <path d="M8 6 H62 C70 6 74 10 78 16 L104 54 H72 C66 54 62 51 58 45 L34 14 C30 9 24 6 8 6 Z" fill="#2f7d3a" />
          <path d="M70 2 H122 C130 2 134 6 138 12 L160 46 V58 H132 C126 58 122 55 118 49 L94 12 C90 6 84 2 70 2 Z" fill="#3c9a48" opacity={0.95} />
        </svg>
      </div>
      <div style={{ height: 5, background: BAND, marginTop: 4, width: "86%" }} />
    </div>
  );
}

/** A whole letter-headed page: header, the document, and the footer kept at the bottom of the page. */
export function LetterheadPage({ children, compact, style }: { children: React.ReactNode; compact?: boolean; style?: React.CSSProperties }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100%", ...style }}>
      <LetterheadHeader compact={compact} />
      <div style={{ flex: 1 }}>{children}</div>
      <LetterheadFooter />
    </div>
  );
}
