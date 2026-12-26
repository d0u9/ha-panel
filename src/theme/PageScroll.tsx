import type { ReactNode } from "react";
import { useKeptScroll } from "../core/kept-scroll";

/** The scrolling body of a page; going back returns to the same position. */
export function PageScroll({ page, children }: { page: string; children: ReactNode }) {
  return (
    <section ref={useKeptScroll(`${page}/scroll`)} className="min-h-0 min-w-0 flex-1 overflow-auto">
      {children}
    </section>
  );
}
