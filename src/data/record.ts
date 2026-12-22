import { ERR_CONNECTION_LOST } from "home-assistant-js-websocket";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * What an error says. HA rejects with a plain record; a lost connection rejects with an error
 * result, which holds that record, or with its bare code.
 */
export function errorMessage(error: unknown, fallback = String(error)) {
  if (error === ERR_CONNECTION_LOST) return "Connection lost";
  const detail = isRecord(error) && isRecord(error.error) ? error.error : error;
  return isRecord(detail) && typeof detail.message === "string" ? detail.message : fallback;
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
