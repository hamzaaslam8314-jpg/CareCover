// Client-side Gmail API invite sender using the user's in-memory Workspace OAuth access token.
import { clearCachedAccessToken, ensureGmailAccessToken } from "./firebase";

export interface SendInviteEmailInput {
  to: string;
  employeeName: string;
  employeeCode: string;
  registrationUrl: string;
  portalTitle: string;
  contactName: string;
  contactPhone: string;
}

function encodeUtf8Base64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeMimeHeader(value: string): string {
  // Encode non-ASCII subjects safely as RFC 2047 UTF-8 Base64.
  if (!/[^\x20-\x7E]/.test(value)) return value;
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildInviteEmailContent(input: SendInviteEmailInput): {
  subject: string;
  body: string;
} {
  const safePortal = sanitizeHeaderValue(input.portalTitle) || "Medical Insurance Portal";
  const subject = `${safePortal} — Complete your dependent registration (HR ID: ${sanitizeHeaderValue(input.employeeCode)})`;
  const body = [
    `Dear ${input.employeeName.trim()},`,
    "",
    `You have been added to the ${safePortal}. Please open your personal registration link below to view your details, review policy documents and contacts, and submit your family/dependent information:`,
    "",
    input.registrationUrl,
    "",
    `When opening the link, enter your HR ID to unlock the form:`,
    `HR ID: ${input.employeeCode.trim()}`,
    "",
    `If you have any questions, please contact ${input.contactName} (${input.contactPhone}).`,
    "",
    "Regards,",
    input.contactName,
  ].join("\n");
  return { subject, body };
}

export function buildInviteMimeRaw(input: SendInviteEmailInput): string {
  const { subject, body } = buildInviteEmailContent(input);
  const to = sanitizeHeaderValue(input.to);
  const mime = [
    `To: ${to}`,
    `Subject: ${encodeMimeHeader(subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    body,
  ].join("\r\n");
  return encodeUtf8Base64Url(mime);
}

async function postGmailSend(token: string, raw: string): Promise<Response> {
  return fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw }),
  });
}

export async function sendEmployeeInviteEmail(
  input: SendInviteEmailInput,
): Promise<{ id?: string }> {
  const raw = buildInviteMimeRaw(input);
  let token = await ensureGmailAccessToken(false);
  let res = await postGmailSend(token, raw);

  if (res.status === 401 || res.status === 403) {
    clearCachedAccessToken();
    token = await ensureGmailAccessToken(true);
    res = await postGmailSend(token, raw);
  }

  if (!res.ok) {
    let message = "Could not send invite email via Gmail.";
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }

  return (await res.json()) as { id?: string };
}
