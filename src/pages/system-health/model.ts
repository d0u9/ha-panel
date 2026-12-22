import type { Discovery, Problem, Update } from "../../core/health";
import text from "./en.json";

/** One thing to look at, and the home's own page for it. The panel never acts on one. */
export interface HealthItem {
  id: string;
  title: string;
  detail: string;
  time?: number;
  href: string;
}

const byTitle = (a: HealthItem, b: HealthItem) => a.title.localeCompare(b.title);

export function problemItem(problem: Problem): HealthItem {
  const { id, kind, title, integration, detail, time, href } = problem;
  // The kind is the title of a problem without a name of its own.
  const parts =
    kind === "repair"
      ? [text.repair, integration, detail]
      : [integration, title && text[kind], detail];
  return { id, title: title ?? text[kind], detail: parts.filter(Boolean).join(" · "), time, href };
}

export function discoveredItems(discovered: readonly Discovery[]): HealthItem[] {
  return discovered
    .map(({ id, name, integration, href }) => ({ id, title: name, detail: integration, href }))
    .sort(byTitle);
}

export function updateItems(
  updates: readonly Update[],
  visible: (id: string) => boolean,
): HealthItem[] {
  return updates
    .filter(({ id }) => visible(id))
    .map(({ id, name, installed, latest, href }) => ({
      id,
      title: name,
      detail: `${installed ?? text.unknown} → ${latest ?? text.unknown}`,
      href,
    }))
    .sort(byTitle);
}
