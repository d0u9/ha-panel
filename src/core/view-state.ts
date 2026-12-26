import { createContext, useContext, useEffect, useState } from "react";
import { isRecord } from "./record";

const entryField = "haPanel";
// Browsers limit how often a page may change its history entry; Safari to 100 times in 30 seconds.
const writeDelay = 500;

/**
 * What the user looks at: the open view, sorting, scroll position. It lives in the browser's own history
 * entry, so going back shows the same again, also when Home Assistant removed the panel in between.
 */
export function createViewState(page: Pick<Window, "history" | "location">) {
  const entry: unknown = page.history.state;
  const kept = isRecord(entry) ? entry[entryField] : undefined;
  let values: Readonly<Record<string, unknown>> = isRecord(kept) ? kept : {};
  let prefix: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function save() {
    clearTimeout(timer);
    timer = undefined;
    const { pathname } = page.location;
    // Once the user left the panel, the current entry is another page's.
    if (prefix === undefined || (pathname !== prefix && !pathname.startsWith(`${prefix}/`))) return;
    page.history.replaceState({ ...page.history.state, [entryField]: values }, "");
  }

  return {
    read: (key: string) => values[key],
    write(key: string, value: unknown) {
      if (Object.is(values[key], value)) return;
      values = { ...values, [key]: value };
      timer ??= setTimeout(save, writeDelay);
    },
    /** Write what still waits, before a link replaces the current entry. */
    flush() {
      if (timer !== undefined) save();
    },
    /** The panel shows the entry the browser is at now, under this path. */
    arrive(path: string) {
      prefix = path;
      save();
    },
    stop: () => clearTimeout(timer),
  };
}

export type ViewState = ReturnType<typeof createViewState>;

const forgetful: Pick<ViewState, "read" | "write"> = { read: () => undefined, write: () => {} };

export const ViewStateContext = createContext(forgetful);

/** A useState that going back restores; `valid` checks what the browser kept. */
export function useViewState<T>(key: string, initial: T, valid: (value: unknown) => value is T) {
  const view = useContext(ViewStateContext);
  const [value, setValue] = useState<T>(() => {
    const kept = view.read(key);
    return valid(kept) ? kept : initial;
  });
  useEffect(() => view.write(key, value), [view, key, value]);
  return [value, setValue] as const;
}
