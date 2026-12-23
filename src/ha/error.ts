import { ERR_CONNECTION_LOST } from "home-assistant-js-websocket";
import { isRecord } from "../core/record";
import text from "./en.json";

/**
 * What an error says. HA rejects with a plain record; a lost connection rejects with an error
 * result, which holds that record, or with its bare code.
 */
export function errorMessage(error: unknown, fallback = String(error)) {
  if (error === ERR_CONNECTION_LOST) return text.connectionLost;
  const detail = isRecord(error) && isRecord(error.error) ? error.error : error;
  return isRecord(detail) && typeof detail.message === "string" ? detail.message : fallback;
}
