import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy",
};

const SECTION_STYLE: React.CSSProperties = { marginBottom: 28 };
const HEADING_STYLE: React.CSSProperties = { fontSize: "1.05rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: 10 };
const BODY_STYLE: React.CSSProperties = { fontSize: "0.92rem", lineHeight: 1.7, color: "var(--text-secondary)" };

export default function PrivacyPolicyPage() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-base)", padding: "48px 20px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 8 }}>
          <img src="/logo.jpg" alt="Horama Specialist Hospital" width={48} height={48} style={{ objectFit: "contain", borderRadius: 8 }} />
          <div>
            <div style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--text-primary)" }}>Horama Specialist Hospital EMR</div>
            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>Privacy Policy</div>
          </div>
        </div>
        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: 36 }}>Last updated: 20 September 2026</div>

        <div style={{ ...BODY_STYLE, marginBottom: 32 }}>
          This policy describes how the Horama Specialist Hospital EMR — an internal hospital
          management system used by Horama Specialist Hospital staff — accesses and uses data
          through its Google API integrations. This system is an internal clinical and
          administrative tool; it is not a consumer product, and members of the public do not
          sign in to it with their own Google accounts.
        </div>

        <div style={SECTION_STYLE}>
          <div style={HEADING_STYLE}>What Google account is used, and why</div>
          <div style={BODY_STYLE}>
            The EMR uses a single Google account operated by the hospital (not a patient&apos;s or
            individual staff member&apos;s personal account) to automate two internal hospital
            operations:
          </div>
        </div>

        <div style={SECTION_STYLE}>
          <div style={HEADING_STYLE}>1. HMO / Insurance authorization emails (Gmail)</div>
          <div style={BODY_STYLE}>
            When the hospital sends a treatment-authorization request to a patient&apos;s HMO
            (health insurance provider) by email, the EMR periodically checks that hospital
            Google account&apos;s inbox for unread replies whose subject line matches the specific
            authorization request it sent (e.g. containing an internal invoice reference such as
            &quot;[INV-1234]&quot;). When a matching reply is found, the EMR reads the reply,
            records it against the corresponding invoice inside the hospital&apos;s own database,
            notifies hospital reception staff, and marks the email as read. It does not read,
            search, or act on any other email in the account.
          </div>
        </div>

        <div style={SECTION_STYLE}>
          <div style={HEADING_STYLE}>2. Ultrasound / radiology scan storage (Google Drive)</div>
          <div style={BODY_STYLE}>
            Ultrasound scan images captured from the hospital&apos;s imaging equipment are
            uploaded to a Google Drive folder under the same hospital-operated Google account, so
            they can be retrieved and displayed within a patient&apos;s record inside the EMR. The
            EMR only creates and reads files it uploads itself — it does not access, list, or
            modify any other files already present in that Google account&apos;s Drive.
          </div>
        </div>

        <div style={SECTION_STYLE}>
          <div style={HEADING_STYLE}>Data sharing</div>
          <div style={BODY_STYLE}>
            Data accessed through these integrations is used solely for the internal hospital
            operations described above. It is not sold, shared, or disclosed to any third party,
            and is not used for advertising or any purpose unrelated to operating the hospital&apos;s
            own EMR.
          </div>
        </div>

        <div style={SECTION_STYLE}>
          <div style={HEADING_STYLE}>Data retention</div>
          <div style={BODY_STYLE}>
            Email correspondence and scan files handled through these integrations are retained
            as part of the hospital&apos;s ordinary medical and billing records, for as long as the
            hospital is required or chooses to retain those records under its own record-keeping
            policies.
          </div>
        </div>

        <div style={SECTION_STYLE}>
          <div style={HEADING_STYLE}>Contact</div>
          <div style={BODY_STYLE}>
            Questions about this policy or how this integration handles data can be sent to{" "}
            <a href="mailto:zakatechsoftware@gmail.com" style={{ color: "var(--teal-400)" }}>
              zakatechsoftware@gmail.com
            </a>
            .
          </div>
        </div>
      </div>
    </div>
  );
}
