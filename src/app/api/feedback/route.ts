import { NextResponse } from "next/server";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Site feedback: saves the message (and an optional screenshot in the
 * private `feedback` bucket) to Supabase, then emails a copy to the
 * support address through Resend when RESEND_API_KEY is set. Signed-in
 * or not, anyone may send; the table is insert-only (0036_feedback.sql).
 * The email is best effort: the saved row is the source of truth.
 *
 * Retention: feedback is kept for 12 months (privacy policy). Each new
 * submission quietly deletes older rows and their screenshots, so no
 * scheduled job is needed.
 */

const SUPPORT = "support@simpleslr.de";
const RETENTION_MONTHS = 12;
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
  await purgeOldFeedback();
  return NextResponse.json({ ok: true });
}

/**
 * Deletes feedback older than the retention period, screenshots first.
 * Needs the service role key (the table is insert-only for clients);
 * without it, or on any error, it does nothing.
 */
async function purgeOldFeedback() {
  const admin = createAdminClient();
  if (!admin) return;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - RETENTION_MONTHS);
  try {
    const { data: old, error } = await admin
      .from("feedback")
      .select("id, screenshot_path")
      .lt("created_at", cutoff.toISOString())
      .limit(500);
    if (error || !old || old.length === 0) return;
    const paths = old
      .map((r) => r.screenshot_path as string | null)
      .filter((p): p is string => Boolean(p));
    if (paths.length > 0) {
      const { error: rmErr } = await admin.storage.from("feedback").remove(paths);
      if (rmErr) return;
    }
    await admin
      .from("feedback")
      .delete()
      .in(
        "id",
        old.map((r) => r.id as string)
      );
  } catch {
    // Best effort: the next submission tries again.
  }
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
