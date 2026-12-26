import { useCallback, useContext } from "react";
import { isRecord } from "./record";
import { ViewStateContext } from "./view-state";

const userInput = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

function isPosition(value: unknown): value is { left: number; top: number } {
  return isRecord(value) && typeof value.left === "number" && typeof value.top === "number";
}

/** Scroll there as soon as the content is large enough, unless the user scrolls first. */
export function restoreScroll(element: HTMLElement, { left, top }: { left: number; top: number }) {
  const observer = new MutationObserver(attempt);
  function stop() {
    observer.disconnect();
    for (const name of userInput) element.removeEventListener(name, stop);
    restoring = false;
  }
  function attempt() {
    element.scrollTo({ left, top, behavior: "instant" });
    if (Math.abs(element.scrollLeft - left) < 2 && Math.abs(element.scrollTop - top) < 2) stop();
  }
  let restoring = true;
  observer.observe(element, { attributes: true, childList: true, subtree: true });
  for (const name of userInput) element.addEventListener(name, stop, { passive: true });
  attempt();
  return { stop, active: () => restoring };
}

/** A ref for an element whose scroll position going back restores. */
export function useKeptScroll(key: string) {
  const view = useContext(ViewStateContext);
  return useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;
      const kept = view.read(key);
      const restore = isPosition(kept) ? restoreScroll(element, kept) : undefined;
      function keep() {
        if (!element || restore?.active()) return;
        view.write(key, { left: element.scrollLeft, top: element.scrollTop });
      }
      element.addEventListener("scroll", keep, { passive: true });
      return () => {
        restore?.stop();
        element.removeEventListener("scroll", keep);
      };
    },
    [view, key],
  );
}
