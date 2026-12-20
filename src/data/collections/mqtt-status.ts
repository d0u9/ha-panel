import { type Connection, getCollection } from "home-assistant-js-websocket";
import { type EntityReference, validReference } from "../entity-policy";
import { isRecord } from "../record";

export interface PublicationStatus {
  topic: string;
  ref: EntityReference;
  lastPublished?: string;
  error?: string;
}

interface Status {
  publications: readonly PublicationStatus[];
  error?: string;
}

function decodeStatus(value: unknown): Status {
  if (!isRecord(value) || !Array.isArray(value.publications))
    throw new Error("Invalid publication status.");
  const publications = value.publications.map((row) => {
    if (
      !isRecord(row) ||
      typeof row.topic !== "string" ||
      !validReference(row.ref) ||
      (row.lastPublished !== undefined &&
        row.lastPublished !== null &&
        typeof row.lastPublished !== "string") ||
      (row.error !== undefined && row.error !== null && typeof row.error !== "string")
    )
      throw new Error("Invalid publication status.");
    return {
      topic: row.topic,
      ref: row.ref,
      lastPublished: typeof row.lastPublished === "string" ? row.lastPublished : undefined,
      error: typeof row.error === "string" ? row.error : undefined,
    };
  });
  return { publications, error: typeof value.error === "string" ? value.error : undefined };
}

export function mqttStatusCollection(connection: Connection) {
  const refresh = async (conn: Connection): Promise<Status> => {
    try {
      return decodeStatus(await conn.sendMessagePromise({ type: "ha_panel/mqtt_export_status" }));
    } catch {
      return { publications: [], error: "Data Hub publication status unavailable." };
    }
  };
  return getCollection(connection, "_haPanel/mqtt-export/status", refresh, async (conn, store) => {
    const timer = setInterval(
      () => void refresh(conn).then((status) => store.setState(status, true)),
      15000,
    );
    return () => clearInterval(timer);
  });
}
