/** What to say about something thrown; `fallback` for a value that is no error. */
export function messageOf(error: unknown, fallback = String(error)): string {
  return error instanceof Error ? error.message : fallback;
}
