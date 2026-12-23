import { createContext, useContext } from "react";

/** A constant message with its values as named fields; never a credential or a request body. */
type Write = (message: string, fields: Readonly<Record<string, unknown>>) => void;

/** The panel's own logging interface. Only main.tsx chooses what is behind it. */
export interface Logger {
  /** Something failed and the panel carries on; the message says how. */
  warning: Write;
}

const silent: Logger = { warning: () => {} };

export const LoggerContext = createContext(silent);

export function useLogger() {
  return useContext(LoggerContext);
}
