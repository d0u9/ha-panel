import type { Logger } from "../core/log";

/** Writes to the browser's console, which filters by level itself. */
export const consoleLogger: Logger = {
  warning: (message, fields) => console.warn(`[ha_panel] ${message}`, fields),
};
