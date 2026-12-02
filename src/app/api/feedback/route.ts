import { NextResponse } from "next/server";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";

/**
 * Site feedback: saves the message (and an optional screenshot in the
 * private `feedback` bucket) to Supabase, then emails a copy to the
 * support address through Resend when RESEND_API_KEY is set. Signed-in
 * or not, anyone may send; the table is insert-only (0036_feedback.sql).
 * The email is best effort: the saved row is the source of truth.
 */

const SUPPORT = "support@simpleslr.de";
const MAX_MESSAGE = 5000;
const MAX_SHOT = 4 * 1024 * 1024;
const SHOT_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

function str(v: FormDataEntryValue | null, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Feedback is not available right now." }, { status: 503 });
  }
  const form = await req.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: "Could not read the form." }, { status: 400 });
  }

  // Honeypot: a hidden field people never fill in. Pretend success.
  if (str(form.get("website"), 200)) return NextResponse.json({ ok: true });

  const message = str(form.get("message"), MAX_MESSAGE);
  if (!message) {
    return NextResponse.json({ error: "Please write a message." }, { status: 400 });
  }
  const page = str(form.get("page"), 500) || null;
  const userAgent = (req.headers.get("user-agent") ?? "").slice(0, 500) || null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let contactEmail: string | null = user?.email ?? null;
  if (!contactEmail) {
    const typed = str(form.get("email"), 254).toLowerCase();
    if (typed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed)) {
      return NextResponse.json({ error: "That email address doesn't look right." }, { status: 400 });
    }
    contactEmail = typed || null;
  }

  const id = crypto.randomUUID();
  let shot: { bytes: Uint8Array; type: string; name: string } | null = null;
  let screenshotPath: string | null = null;
  const file = form.get("screenshot");
  if (file instanceof File && file.size > 0) {
    const ext = SHOT_TYPES[file.type];
    if (!ext) {
      return NextResponse.json({ error: "Screenshots must be PNG, JPEG, WebP, or GIF images." }, { status: 400 });
    }
    if (file.size > MAX_SHOT) {
      return NextResponse.json({ error: "Screenshots can be up to 4 MB." }, { status: 400 });
    }
    shot = { bytes: new Uint8Array(await file.arrayBuffer()), type: file.type, name: `screenshot.${ext}` };
    const path = `${id}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("feedback")
      .upload(path, shot.bytes, { contentType: file.type });
    // A failed upload shouldn't lose the message; it still goes out by email.
    if (!upErr) screenshotPath = path;
  }

  const { error } = await supabase.from("feedback").insert({
    id,
    user_id: user?.id ?? null,
    contact_email: contactEmail,
    message,
    page,
    user_agent: userAgent,
    screenshot_path: screenshotPath,
  });
  if (error) {
    return NextResponse.json(
      { error: "Your feedback couldn't be saved. Please try again, or email support@simpleslr.de." },
      { status: 500 },
    );
  }

  await emailSupport({ message, page, contactEmail, userAgent, shot, signedIn: Boolean(user) });
  return NextResponse.json({ ok: true });
}

async function emailSupport(f: {
  message: string;
  page: string | null;
  contactEmail: string | null;
  userAgent: string | null;
  shot: { bytes: Uint8Array; type: string; name: string } | null;
  signedIn: boolean;
}) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  const from = f.contactEmail
    ? `${f.contactEmail}${f.signedIn ? "" : " (not verified)"}`
    : "anonymous visitor";
  const firstLine = f.message.split("\n")[0].slice(0, 60);
  const html = `
    <p style="white-space:pre-wrap">${escapeHtml(f.message)}</p>
    <hr>
    <p style="color:#666;font-size:13px">
      From: ${escapeHtml(from)}<br>
      Page: ${escapeHtml(f.page ?? "unknown")}<br>
      Browser: ${escapeHtml(f.userAgent ?? "unknown")}
    </p>`;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "SimpleSLR Feedback <feedback@simpleslr.de>",
        to: [SUPPORT],
        ...(f.contactEmail ? { reply_to: f.contactEmail } : {}),
        subject: `Feedback: ${firstLine}`,
        html,
        ...(f.shot
          ? {
              attachments: [
                { filename: f.shot.name, content: Buffer.from(f.shot.bytes).toString("base64") },
              ],
            }
          : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // Best effort: the submission is already saved in Supabase.
  }
}
