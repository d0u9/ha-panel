/** What the home reports as wrong; each kind has its own text. */
export type ProblemKind =
  | "repair"
  | "setupError"
  | "setupRetry"
  | "migrationError"
  | "failedUnload"
  | "loginFailed"
  | "addressBanned"
  | "invalidConfig";

export interface Problem {
  id: string;
  kind: ProblemKind;
  /** The name of what has the problem; without one the kind alone says it. */
  title?: string;
  integration?: string;
  detail?: string;
  time?: number;
  /** The home's own page for it. */
  href: string;
}

export interface Discovery {
  id: string;
  name: string;
  integration: string;
  href: string;
}

export interface Update {
  id: string;
  name: string;
  installed?: string;
  latest?: string;
  href: string;
}

/** Times in milliseconds: null when there is none, undefined when unknown. */
export interface BackupTimes {
  lastSuccess?: number | null;
  lastAttempt?: number | null;
  next?: number | null;
  href: string;
}

export type HealthSource = "entries" | "flows" | "issues" | "notifications" | "titles" | "texts";

export interface Health {
  problems: readonly Problem[];
  updates: readonly Update[];
  discovered: readonly Discovery[];
  /** Undefined when the home has no backup. */
  backup?: BackupTimes;
  loading: boolean;
  /** Whether a list is missing; without its texts one is still complete. */
  error: boolean;
  failures: readonly { source: HealthSource; message: string }[];
}
