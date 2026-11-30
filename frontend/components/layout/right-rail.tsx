"use client";

import { usePathname } from "next/navigation";
import { SearchTips } from "@/components/explore/search-tips";

/** From 1100px. Shows nothing needing data the backend lacks: no people suggestions. */
export function RightRail() {
  const pathname = usePathname();
  return (
    <aside
      aria-label="About Hopsnop"
      className="sticky top-6 hidden w-60 shrink-0 flex-col gap-4 self-start wide:flex"
    >
      {pathname === "/search" && (
        <div className="rounded-tile surface-shell">
          <SearchTips />
        </div>
      )}
      <p className="px-2 text-meta font-medium text-muted">Hopsnop · Early preview</p>
    </aside>
  );
}
