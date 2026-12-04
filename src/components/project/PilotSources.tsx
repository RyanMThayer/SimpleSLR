import MethodSources, { type MethodSource } from "@/components/MethodSources";

/**
 * The methodological sources for the pilot screening round. Kept in
 * one place for Settings and the pilot page.
 */
export const PILOT_SOURCES: MethodSource[] = [
  { id: "kitchenham2007", where: "Sections 6.2.1 and 6.2.3" },
  { id: "lefebvre2025", where: "Section 4.6.4" },
];

export default function PilotSources({ className = "" }: { className?: string }) {
  return <MethodSources sources={PILOT_SOURCES} className={className} />;
}
