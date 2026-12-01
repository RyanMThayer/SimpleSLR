"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";

/**
 * "Back" that returns to the page the reader came from, when that page
 * is part of this site (e.g. Project settings opening a help page).
 * Opened directly or from another site, it follows the fallback link:
 * a `?from=<review id>` parameter points it at that review's settings,
 * otherwise it goes to `fallback`.
 */
export default function BackLink({
  fallback,
  label,
  className,
}: {
  fallback: string;
  label: string;
  className?: string;
}) {
  const router = useRouter();
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    let sameSite = false;
    try {
      sameSite = Boolean(document.referrer) && new URL(document.referrer).origin === window.location.origin;
    } catch {
      sameSite = false;
    }
    if (sameSite && window.history.length > 1) {
      e.preventDefault();
      window.history.back();
      return;
    }
    const from = new URLSearchParams(window.location.search).get("from");
    if (from && /^[0-9a-f-]{36}$/i.test(from)) {
      e.preventDefault();
      router.push(`/projects/${from}/settings`);
    }
  }
  return (
    <Link href={fallback} onClick={onClick} className={className}>
      &larr; {label}
    </Link>
  );
}
