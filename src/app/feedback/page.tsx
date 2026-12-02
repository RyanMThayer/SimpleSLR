import type { Metadata } from "next";
import LegalPage from "@/components/LegalPage";
import FeedbackForm from "@/components/FeedbackForm";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Feedback · SimpleSLR",
  description: "Tell us what works, what doesn't, and what you'd like to see.",
};

/**
 * Feedback form, reachable from the site footer and the profile menu.
 * `?from=<path>` records the page the sender was on.
 */
export default async function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const sp = await searchParams;
  // Only same-site paths; anything else is dropped.
  const from =
    typeof sp.from === "string" && sp.from.startsWith("/") && !sp.from.startsWith("//")
      ? sp.from.slice(0, 500)
      : null;

  let email: string | null = null;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    email = user?.email ?? null;
  }

  return (
    <LegalPage
      title="Send feedback"
      back={{ label: "Back", fallback: email ? "/dashboard" : "/" }}
    >
      <p className="text-sm leading-6 text-zinc-700 dark:text-zinc-300">
        Found a bug, missing a feature, or something felt confusing? Tell
        us here. Every message is read.
      </p>
      <FeedbackForm email={email} from={from} />
    </LegalPage>
  );
}
