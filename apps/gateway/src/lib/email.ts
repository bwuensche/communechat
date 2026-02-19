// Email service for sending verification emails
// In development: logs to console
// In production: extend to use Resend, SendGrid, etc.

import { createLogger } from "@commune/utils/logger";

const logger = createLogger("email");

const BASE_URL = process.env.BASE_URL || "http://localhost:5173";

export interface EmailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendEmail(options: EmailOptions): Promise<void> {
  // In development, log email to console
  if (process.env.NODE_ENV !== "production") {
    logger.info(
      {
        to: options.to,
        subject: options.subject,
        text: options.text,
      },
      "Email sent (dev mode - logged to console)",
    );
    console.log("\n========== EMAIL ==========");
    console.log(`To: ${options.to}`);
    console.log(`Subject: ${options.subject}`);
    console.log(`Body:\n${options.text}`);
    console.log("===========================\n");
    return;
  }

  // Production: implement actual email sending here
  // Example: Resend, SendGrid, SES, etc.
  throw new Error("Production email sending not configured");
}

export async function sendVerificationEmail(
  email: string,
  token: string,
): Promise<void> {
  const verificationUrl = `${BASE_URL}/verify-email?token=${token}`;

  await sendEmail({
    to: email,
    subject: "Verify your Commune account",
    text: `Welcome to Commune!

Please verify your email address by clicking the link below:

${verificationUrl}

Or use this verification token: ${token}

This link will expire in 24 hours.

If you didn't create an account, you can safely ignore this email.

- The Commune Team`,
    html: `
      <h1>Welcome to Commune!</h1>
      <p>Please verify your email address by clicking the link below:</p>
      <p><a href="${verificationUrl}">Verify Email Address</a></p>
      <p>Or use this verification token: <code>${token}</code></p>
      <p>This link will expire in 24 hours.</p>
      <p>If you didn't create an account, you can safely ignore this email.</p>
      <p>- The Commune Team</p>
    `,
  });
}
