"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Link to /feedback that remembers which page it was clicked on. */
export default function FeedbackLink({
  className,
  children = "Feedback",
  onClick,
}: {
  className?: string;
  children?: ReactNode;
  onClick?: () => void;
}) {
  const path = usePathname();
  const href =
    path && path !== "/feedback"
      ? `/feedback?from=${encodeURIComponent(path)}`
      : "/feedback";
  return (
    <Link href={href} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}
