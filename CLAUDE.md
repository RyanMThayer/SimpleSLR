@AGENTS.md

# UI conventions

SimpleSLR should look like one site. Before adding UI, find the existing page or component that already does the job and reuse it. Do not write a new page shell, header, nav or card style.

## Shared pieces

- **Public long-form pages** (Methods `/references`, Guide subpages, About, Privacy, Terms, Imprint, Feedback): `src/components/LegalPage.tsx`. It provides the header, title block, left-hand section list, content column and footer. Each `LegalSection` becomes a section with an anchor and an entry in the left list. Pass `intro` for a paragraph under the title and `back` for a Back link.
- **Section list**: `src/components/SectionNav.tsx`. It sits on the left on every long-form page. The Guide overview (`src/app/guide/page.tsx`) uses it with numbered steps.
- **Public header and footer**: `SiteHeader.tsx` and `SiteFooter.tsx`. In the app, use `AppHeader.tsx`.
- **Method citations**: `src/components/MethodSources.tsx`, which reads from `src/lib/references.ts`. Every methodological feature cites its source this way, in APA 7, with a working link.
- **Colors and fonts**: `src/app/globals.css`. `zinc-*` is the warm neutral scale and `teal-*` is the muted Oxford navy accent. They keep these Tailwind names on purpose. Fonts are IBM Plex Sans, Serif and Mono. Add no new color scales.
- **Screens shown in docs**: render the app's own presentational components with sample data, as `src/app/guide/openproject/page.tsx` does with `TeamMapping` and `ScheduleView`. Do not draw lookalike mockups. When a docs example needs an app screen, split out a presentational component that takes props and keep data loading in the card.

## Before opening a PR that changes UI

1. Open an existing page of the same kind next to your change at the same width, for example Methods next to a Guide page. Check that width, nav position, headings, spacing and colors match.
2. Take screenshots of both at 1440 px wide and at phone width, and include them with the PR.
3. Copy is plain academic American English. Use no marketing tone and no decorative cards, accent bars or badges that the rest of the site lacks.
