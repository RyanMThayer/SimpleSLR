import type { ReactNode } from "react";

/**
 * Small line illustrations for the landing page feature cards. They are
 * drawn here (not official logos) so every icon shares one stroke
 * weight and picks up the theme's ink colour through currentColor.
 * Accent shapes use fillOpacity (not opacity) so their outlines stay
 * crisp while the fill tints in both light and dark themes.
 */

export type FeatureIconName =
  | "prisma"
  | "dual"
  | "snowball"
  | "concepts"
  | "ai"
  | "openproject"
  | "zotero"
  | "privacy";

const ICONS: Record<FeatureIconName, ReactNode> = {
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
  // A Gantt chart of work packages, as in project planning tools.
  openproject: (
    <>
      <path d="M3 3v18h18" />
      <rect x="6" y="5.5" width="8" height="3" rx="1" fill="currentColor" fillOpacity={0.25} />
      <rect x="9" y="10.5" width="9" height="3" rx="1" />
      <rect x="7" y="15.5" width="6" height="3" rx="1" fill="currentColor" fillOpacity={0.25} />
      <path d="M14 7h2.5v5" className="opacity-60" />
    </>
  ),
  // A shelf of library books with a sync arrow.
  zotero: (
    <>
      <path d="M4 4h3v16H4zM8 6h3v14H8z" />
      <path d="m12.5 7.2 2.8-.8 3.6 12.9-2.8.8z" fill="currentColor" fillOpacity={0.25} />
      <path d="M3 21h18" className="opacity-60" />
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
        {ICONS[name]}
      </svg>
    </span>
  );
}
