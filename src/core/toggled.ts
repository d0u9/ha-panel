/** The chosen values with this one added or taken out, each once. */
export function toggled(chosen: readonly string[], value: string, on: boolean): string[] {
  return on ? Array.from(new Set([...chosen, value])) : chosen.filter((other) => other !== value);
}
