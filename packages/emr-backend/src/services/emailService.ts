import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: Number(process.env.SMTP_PORT) || 587,
  secure: false, // true for 465, false for other ports
  family: 4, // Force IPv4 to prevent ENETUNREACH errors on systems without IPv6 routing
  auth: {
    user: process.env.SMTP_USER || process.env.GMAIL_USER, // Fallback to GMAIL_USER if configured
    pass: process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD,
  },
} as any);

export const sendEmail = async (to: string, subject: string, text: string, html?: string) => {
  if (!to) throw new Error("Email recipient is required");
  
  const mailOptions = {
    from: `"Horama EMR" <${process.env.SMTP_USER || process.env.GMAIL_USER || "no-reply@horamaemr.com"}>`,
    to,
    subject,
    text,
    html: html || text,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`[Email Service] Sent email to ${to}: ${info.messageId}`);
    return info;
  } catch (error: any) {
    console.error(`[Email Service] Error sending email: ${error.message}`);
    throw new Error(`Failed to send email: ${error.message}`);
  }
};
