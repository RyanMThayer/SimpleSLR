"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

/**
 * The public site header: wordmark, three plain links, and Sign in
 * (or Dashboard for a signed-in visitor). Used on every page outside
 * the app; signed-in pages use AppHeader instead. Below the sm
 * breakpoint the links fold into a Menu button.
 */

// Features is a section of the homepage, so it is never marked active.
const NAV: { href: string; label: string; match: (path: string) => boolean }[] = [
  { href: "/#features", label: "Features", match: () => false },
  { href: "/guide", label: "Guide", match: (p: string) => p.startsWith("/guide") },
  { href: "/references", label: "Methods", match: (p: string) => p.startsWith("/references") },
  { href: "/about", label: "About", match: (p: string) => p.startsWith("/about") },
];

export default function SiteHeader() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const configured = isSupabaseConfigured();

  // Reads the stored session only (no network call), so the header
  // can show Dashboard instead of Sign in without making the page
  // dynamic on the server.
  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    createClient()
      .auth.getSession()
      .then(({ data }) => {
        if (!cancelled) setSignedIn(Boolean(data.session));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [configured]);

  const linkCls = (active: boolean) =>
    `text-sm underline-offset-[6px] decoration-2 transition-colors ${
      active
        ? "font-medium text-zinc-900 underline decoration-teal-700 dark:text-zinc-50 dark:decoration-teal-400"
        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
    }`;

  // Hidden on the login page itself, where it would point to itself.
  const account = configured && pathname !== "/login" ? (
    <Link
      href={signedIn ? "/dashboard" : "/login"}
      className="rounded-md border border-zinc-300 px-3.5 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
    >
      {signedIn ? "Dashboard" : "Sign in"}
    </Link>
  ) : null;

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] print:hidden dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex w-full items-center justify-between gap-4 px-6 py-4 sm:px-8 lg:px-12">
        <Link
          href="/"
          className="font-serif text-lg font-semibold text-zinc-900 hover:text-zinc-600 dark:text-zinc-50 dark:hover:text-zinc-300"
        >
          SimpleSLR
        </Link>

        <div className="flex items-center gap-6">
          <nav aria-label="Site" className="hidden items-center gap-6 sm:flex">
            {NAV.map((n) => {
              const active = n.match(pathname);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={linkCls(active)}
                >
                  {n.label}
                </Link>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="site-menu"
            className="text-sm text-zinc-600 hover:text-zinc-900 sm:hidden dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            {open ? "Close" : "Menu"}
          </button>
          {account}
        </div>
      </div>

      {open && (
        <nav
          id="site-menu"
          aria-label="Site"
          className="border-t border-zinc-200 px-6 py-2 sm:hidden dark:border-zinc-800"
        >
          <ul className="flex flex-col">
            {NAV.map((n) => {
              const active = n.match(pathname);
              return (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`block py-2.5 ${linkCls(active)}`}
                  >
                    {n.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </header>
  );
}
