export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The entry a key from outside names; never one every object inherits, such as "constructor". */
export function ownEntry<T>(entries: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(entries, key) ? entries[key] : undefined;
}

export function optionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "string") throw new Error("Invalid string.");
  return value || undefined;
}

export function requiredString(value: unknown) {
  const result = optionalString(value);
  if (result === undefined) throw new Error("Missing string.");
  return result;
}

export function records<T>(data: unknown, decode: (record: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(data)) throw new Error("Invalid list.");
  return data.map((record) => {
    if (!isRecord(record)) throw new Error("Invalid list entry.");
    return decode(record);
  });
}
