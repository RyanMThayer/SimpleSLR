"use client";

import { useState } from "react";

const MAX_MESSAGE = 5000;
const MAX_SHOT = 4 * 1024 * 1024;

/**
 * The feedback form itself: a message, an optional screenshot, and
 * (only when signed out) an optional reply address. The page the
 * sender came from is attached automatically.
 */
export default function FeedbackForm({
  email,
  from,
}: {
  email: string | null;
  from: string | null;
}) {
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const input =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50";
  const label = "mb-1 block text-sm font-medium text-zinc-800 dark:text-zinc-200";
  const hint = "mt-1 text-xs text-zinc-500 dark:text-zinc-400";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !message.trim()) return;
    if (file && file.size > MAX_SHOT) {
      setError("Screenshots can be up to 4 MB.");
      return;
    }
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set("message", message.trim());
    if (from) fd.set("page", from);
    if (!file) fd.delete("screenshot");
    try {
      const res = await fetch("/api/feedback", { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) {
        setError(body.error ?? "Something went wrong. Please try again.");
      } else {
        setSent(true);
      }
    } catch {
      setError("Couldn't reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="rounded-xl border border-teal-200 bg-teal-50 p-5 text-sm text-teal-900 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-100">
        <p className="font-medium">Thanks, your feedback was sent.</p>
        <button
          type="button"
          onClick={() => {
            setSent(false);
            setMessage("");
            setFile(null);
          }}
          className="mt-2 text-teal-700 underline underline-offset-2 dark:text-teal-300"
        >
          Send more feedback
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div>
        <label htmlFor="fb-message" className={label}>
          Message
        </label>
        <textarea
          id="fb-message"
          name="message"
          required
          rows={7}
          maxLength={MAX_MESSAGE}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="What happened, or what would make SimpleSLR better for you?"
          className={input}
        />
      </div>

      <div>
        <label htmlFor="fb-shot" className={label}>
          Screenshot <span className="font-normal text-zinc-500">(optional)</span>
        </label>
        <input
          id="fb-shot"
          name="screenshot"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block text-sm text-zinc-700 file:mr-3 file:rounded-md file:border file:border-zinc-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:text-zinc-700 dark:text-zinc-300 dark:file:border-zinc-700 dark:file:bg-zinc-900 dark:file:text-zinc-300"
        />
        <p className={hint}>PNG, JPEG, WebP, or GIF, up to 4 MB.</p>
      </div>

      {!email && (
        <div>
          <label htmlFor="fb-email" className={label}>
            Your email <span className="font-normal text-zinc-500">(optional)</span>
          </label>
          <input
            id="fb-email"
            name="email"
            type="email"
            maxLength={254}
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="Only if you'd like a reply"
            className={input}
          />
        </div>
      )}

      {/* Honeypot for bots; hidden from people and screen readers. */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
      />

      <p className={hint}>
        {email ? <>Sent as {email}. </> : null}
        {from ? <>We&apos;ll include the page you were on ({from}). </> : null}
        See the{" "}
        <a href="/privacy" className="underline underline-offset-2">
          privacy policy
        </a>{" "}
        for how feedback is handled.
      </p>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div>
        <button
          type="submit"
          disabled={busy || !message.trim()}
          className="rounded-md bg-teal-700 px-5 py-2 text-sm font-medium text-zinc-50 transition-colors hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-400 dark:text-teal-950 dark:hover:bg-teal-300"
        >
          {busy ? "Sending..." : "Send feedback"}
        </button>
      </div>
    </form>
  );
}
