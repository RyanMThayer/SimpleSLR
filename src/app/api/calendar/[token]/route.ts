import { createAdminClient } from "@/lib/supabase/admin";
import { buildFeed, feedTokenHash, isFeedToken } from "@/lib/calendarFeed";

/**
 * GET /api/calendar/<token>.ics: one user's review deadlines as an
 * iCalendar subscription for Outlook, Google or Apple Calendar.
 * Calendar apps send no session, so the long random token is the only
 * credential; an unknown token gets a plain 404.
 */

export const maxDuration = 30;

function notFound() {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const raw = (await params).token ?? "";
  const token = raw.endsWith(".ics") ? raw.slice(0, -4) : raw;
  if (!isFeedToken(token)) return notFound();
  const admin = createAdminClient();
  if (!admin) return notFound();

  const { data: feed } = await admin
    .from("calendar_feeds")
    .select("user_id")
    .eq("token_hash", feedTokenHash(token))
    .maybeSingle();
  if (!feed?.user_id) return notFound();

  const origin = new URL(req.url).origin;
  const body = await buildFeed(admin, feed.user_id as string, origin);
  await admin
    .from("calendar_feeds")
    .update({ last_fetched_at: new Date().toISOString() })
    .eq("user_id", feed.user_id);

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="simpleslr-deadlines.ics"',
      "Cache-Control": "private, max-age=900",
      "X-Robots-Tag": "noindex",
    },
  });
}
