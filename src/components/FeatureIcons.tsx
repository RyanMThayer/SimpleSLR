import type React from "react";
import type { ReactNode } from "react";
import { BRANDS, type BrandName } from "@/components/BrandMark";

/**
 * Small line illustrations for the landing page feature cards. Most are
 * drawn here so every icon shares one stroke weight and picks up the
 * theme's ink color through currentColor. Integrations (OpenProject,
 * Zotero, Mendeley) use their official marks instead (see BrandMark.tsx).
 * Accent shapes use fillOpacity (not opacity) so their outlines stay
 * crisp while the fill tints in both light and dark themes.
 */

export type FeatureIconName =
  | BrandName
  | "prisma"
  | "dual"
  | "snowball"
  | "concepts"
  | "ai"
  | "privacy"
  | "setup"
  | "search"
  | "calendar";

const ICONS: Record<Exclude<FeatureIconName, BrandName>, ReactNode> = {
  // Three setting sliders: the choices made when a review starts.
  setup: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" className="opacity-60" />
      <circle cx="9" cy="6" r="2.2" fill="currentColor" fillOpacity={0.25} />
      <circle cx="15.5" cy="12" r="2.2" fill="currentColor" fillOpacity={0.25} />
      <circle cx="7" cy="18" r="2.2" fill="currentColor" fillOpacity={0.25} />
    </>
  ),
  // A magnifier over a boolean string's grouped terms.
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
      <path d="M7.5 9h6M7.5 12h4" className="opacity-60" />
    </>
  ),
  // A PRISMA style flow: identification box narrowing to included.
  prisma: (
    <>
      <rect x="3" y="3" width="18" height="4" rx="1" />
      <rect x="5.5" y="10" width="13" height="4" rx="1" />
      <rect x="8" y="17" width="8" height="4" rx="1" fill="currentColor" fillOpacity={0.25} />
      <path d="M12 7v3M12 14v3" />
    </>
  ),
  // Two reviewers' independent ticks.
  dual: (
    <>
      <circle cx="8.5" cy="12" r="5.5" />
      <circle cx="15.5" cy="12" r="5.5" fill="currentColor" fillOpacity={0.18} />
      <path d="m6.3 12 1.5 1.5 2.6-3M13.3 12l1.5 1.5 2.6-3" />
    </>
  ),
  // A snowball made of linked citation nodes, rolling with a trail.
  snowball: (
    <>
      <circle cx="13" cy="12" r="8" />
      <circle cx="10.5" cy="9.5" r="1.4" fill="currentColor" />
      <circle cx="16" cy="10" r="1.1" fill="currentColor" />
      <circle cx="12.5" cy="15.5" r="1.1" fill="currentColor" />
      <path d="m10.5 9.5 5.5.5-3.5 5.5-2-6" className="opacity-60" />
      <path d="M2 18h3M1.5 14.5h2" className="opacity-60" />
    </>
  ),
  // A concept matrix with an opening quotation mark.
  concepts: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 9h18M3 14.5h18M9 4v16M15 4v16" className="opacity-60" />
      <rect x="9" y="9" width="6" height="5.5" fill="currentColor" fillOpacity={0.25} stroke="none" />
    </>
  ),
  // A sparkle beside an on/off switch: AI is optional.
  ai: (
    <>
      <path d="M9 2.5c.5 3 1.5 4 4.5 4.5-3 .5-4 1.5-4.5 4.5-.5-3-1.5-4-4.5-4.5 3-.5 4-1.5 4.5-4.5Z" fill="currentColor" fillOpacity={0.25} />
      <path d="M17.5 3v3M16 4.5h3" />
      <rect x="4" y="14" width="16" height="7" rx="3.5" />
      <circle cx="16.5" cy="17.5" r="2" fill="currentColor" />
    </>
  ),
  // A calendar page with one marked day.
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
      <rect x="13" y="13" width="4" height="4" rx="0.8" fill="currentColor" fillOpacity={0.25} />
    </>
  ),
  // A shield with a keyhole.
  privacy: (
    <>
      <path d="M12 2.5 4.5 5.5v6c0 4.5 3.2 8.3 7.5 10 4.3-1.7 7.5-5.5 7.5-10v-6z" />
      <path d="M12 2.5 4.5 5.5v6c0 4.5 3.2 8.3 7.5 10z" fill="currentColor" fillOpacity={0.18} stroke="none" />
      <circle cx="12" cy="11" r="1.8" />
      <path d="M12 12.8v3" />
    </>
  ),
};

export default function FeatureIcon({ name }: { name: FeatureIconName }) {
  if (name in BRANDS) {
    const mark = BRANDS[name as BrandName];
    // Brand color on white in light mode; white on the brand color in
    // dark mode (the press kits' inverted variant).
    return (
      <span
        aria-hidden="true"
        style={{ "--brand": mark.color } as React.CSSProperties}
        className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-white text-(--brand) ring-1 ring-zinc-200 dark:bg-(--brand) dark:text-white dark:ring-(--brand)"
      >
        <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor">
          <path d={mark.path} />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-teal-50 text-teal-700 ring-1 ring-teal-100 transition-colors group-hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-300 dark:ring-teal-900 dark:group-hover:bg-teal-900"
    >
      <svg
        viewBox="0 0 24 24"
        width="30"
        height="30"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {ICONS[name as Exclude<FeatureIconName, BrandName>]}
      </svg>
    </span>
  );
}
