import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { decryptToken, encryptToken, secretKeyConfigured } from "@/lib/openproject/crypto";
import { feedTokenHash, feedUrl, newFeedToken } from "@/lib/calendarFeed";

/**
 * The signed-in user's calendar feed link (migration 0041).
 *   get    the link, created on first use
 *   reset  a new link; the old one stops working at once
 * The token is stored hashed (for the feed's lookup) and encrypted (so
 * the same link can be shown again); only this server can decrypt it.
 */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!secretKeyConfigured()) return NextResponse.json({ error: "Calendar links are not available yet." });

  const body = ((await req.json().catch(() => null)) ?? {}) as { action?: string };
  const origin = new URL(req.url).origin;

  const save = async () => {
    const token = newFeedToken();
    const { error } = await supabase.from("calendar_feeds").upsert(
      {
        user_id: user.id,
        token_hash: feedTokenHash(token),
        token_ciphertext: encryptToken(token),
        created_at: new Date().toISOString(),
        last_fetched_at: null,
      },
      { onConflict: "user_id" }
    );
    if (error) throw new Error(error.message);
    return token;
  };

  try {
    if (body.action === "reset") {
      return NextResponse.json({ url: feedUrl(origin, await save()) });
    }
    const { data, error } = await supabase
      .from("calendar_feeds")
      .select("token_ciphertext")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) {
      return NextResponse.json({
        error: /calendar_feeds/.test(error.message)
          ? "Calendar links need migration 0041_schedule_calendar.sql. Run it in the Supabase SQL Editor first."
          : error.message,
      });
    }
    const token = data?.token_ciphertext ? decryptToken(data.token_ciphertext as string) : await save();
    return NextResponse.json({ url: feedUrl(origin, token) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) });
  }
}
