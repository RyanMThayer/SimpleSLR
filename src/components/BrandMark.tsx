import type React from "react";

/**
 * Official marks of the tools SimpleSLR integrates with, used only to say
 * that SimpleSLR works with that product. Paths come from Simple Icons
 * (https://simpleicons.org), which takes them from each owner's brand kit:
 *
 * - OpenProject: press kit, "You may use our logos to inform about
 *   OpenProject" (https://www.openproject.org/press/).
 * - Zotero: brand page, "Feel free to use Zotero artwork to promote
 *   Zotero" (https://www.zotero.org/support/brand).
 * - Mendeley: Elsevier publishes no brand guide for Mendeley; the mark is
 *   used here only to name the integration, never to suggest endorsement.
 *
 * Each is shown in its brand color on light backgrounds and in white on
 * dark ones (the kits' inverted variant), never recolored to the theme.
 */

export type BrandName = "openproject" | "zotero" | "mendeley";

export const BRANDS: Record<BrandName, { title: string; color: string; path: string }> = {
  openproject: {
    title: "OpenProject",
    color: "#0770B8",
    path: "M19.35.37h-1.86a4.628 4.628 0 0 0-4.652 4.624v5.609H4.652A4.628 4.628 0 0 0 0 15.23v3.721c0 2.569 2.083 4.679 4.652 4.679h1.86c2.57 0 4.652-2.11 4.652-4.679v-3.72c0-.063 0-.158-.005-.158H8.373v3.88c0 1.026-.835 1.886-1.861 1.886h-1.86c-1.027 0-1.861-.864-1.861-1.886V15.23a1.839 1.839 0 0 1 1.86-1.833h14.697c2.57 0 4.652-2.11 4.652-4.679V4.997A4.628 4.628 0 0 0 19.35.37Zm1.861 8.345c0 1.026-.835 1.886-1.861 1.886h-3.721V4.997a1.839 1.839 0 0 1 1.86-1.833h1.86a1.839 1.839 0 0 1 1.862 1.833zm-8.373 9.706a.236.236 0 0 0 0 .03c0 .746.629 1.344 1.396 1.344.767 0 1.395-.594 1.395-1.34a.188.188 0 0 0 0-.034v-3.35h-2.791z",
  },
  zotero: {
    title: "Zotero",
    color: "#CC2936",
    path: "M21.231 2.462 7.18 20.923h14.564V24H2.256v-2.462L16.308 3.076H2.975V0h18.256v2.462z",
  },
  mendeley: {
    title: "Mendeley",
    color: "#9D1620",
    path: "M12.0037 9.1684h.019a2.355 2.355 0 011.5038 4.1655 1.8076 1.8076 0 01-.8561.452 2.348 2.348 0 01-.6487.0923h-.019c-.2246 0-.4421-.033-.6487-.0922a1.8126 1.8126 0 01-.8561-.4521 2.346 2.346 0 01-.8511-1.8106 2.358 2.358 0 012.3569-2.355m-9.9731 9.474c1.2652.1583 2.388-.762 2.5073-2.0573a2.4442 2.4442 0 00-.2136-1.236c-1.7724-3.8889 6.9726-3.978 5.4949-.3078l-.01.016c-.6988 1.1178-.3198 2.5695.841 3.2402.4272.2486.9003.3508 1.3625.3308.4622.02.9354-.0822 1.3624-.3308 1.161-.6717 1.54-2.1224.8412-3.2402l-.01-.016c-1.4778-3.6703 7.2682-3.581 5.4938.3077a2.4462 2.4462 0 00-.2126 1.2361c.1203 1.2953 1.2422 2.2156 2.5083 2.0572a2.345 2.345 0 001.4246-.7368s.5885-.4883.5795-1.7334c-.008-1.0156-.5795-1.578-.5795-1.578a2.2116 2.2116 0 00-1.8145-.6456c-1.6231-.036-1.8637-1.3073-1.4056-3.7033.1685-.4251.2416-.8802.2266-1.3354a3.4166 3.4166 0 00-2.1304-3.2953c-.039-.017-.0782-.03-.1183-.0461a1.5138 1.5138 0 00-.1343-.0461 3.4156 3.4156 0 00-4.004 1.4526c-.8171.8973-1.187 1.4417-2.0272 1.4417-.799 0-1.211-.5444-2.0271-1.4417a3.4126 3.4126 0 00-4.1374-1.4075c-.0401.016-.0792.029-.1193.0461a3.4156 3.4156 0 00-2.1294 3.2953c-.016.4552.0582.9103.2256 1.3354.4581 2.397.2175 3.6672-1.4045 3.7033-.795-.0852-1.3885.2426-1.988.8431-.6016.5995-.5514 2.2056 0 2.9063.4.5103.9423.8632 1.598.9454",
  },
};

/**
 * The bare mark, sized to sit beside text (headings, buttons). By default
 * it is drawn in the brand color, white in dark mode; pass `plain` to use
 * the surrounding text color instead, for example inside a selected
 * button where the brand color would not read.
 */
export default function BrandMark({
  name,
  size = 16,
  plain = false,
  className = "",
}: {
  name: BrandName;
  size?: number;
  plain?: boolean;
  className?: string;
}) {
  const brand = BRANDS[name];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      className={`shrink-0 ${plain ? "" : "text-(--brand) dark:text-white"} ${className}`}
      style={plain ? undefined : ({ "--brand": brand.color } as React.CSSProperties)}
    >
      <path d={brand.path} />
    </svg>
  );
}
