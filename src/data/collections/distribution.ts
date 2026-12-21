import { type Connection, getCollection } from "home-assistant-js-websocket";
import {
  type DistributionCatalog,
  decodeCatalog,
  decodePublicationStatus,
  decodeValidation,
  type NativeDistribution,
  type PublicationStatus,
} from "../distribution";
import { isRecord } from "../record";

type CatalogState =
  | { status: "ready"; catalog: DistributionCatalog }
  | { status: "error"; message: string };

export function distributionError(error: unknown): string {
  if (isRecord(error) && typeof error.message === "string") return error.message;
  return "Data Hub request failed.";
}

export function distributionCatalog(connection: Connection) {
  return getCollection(
    connection,
    "_haPanel/distribution/schema",
    async (conn): Promise<CatalogState> => {
      try {
        return {
          status: "ready",
          catalog: decodeCatalog(
            await conn.sendMessagePromise({ type: "ha_panel/distribution_schema" }),
          ),
        };
      } catch (error) {
        return { status: "error", message: distributionError(error) };
      }
    },
  );
}

export async function validateDistribution(connection: Connection, block: NativeDistribution) {
  return decodeValidation(
    await connection.sendMessagePromise({ type: "ha_panel/distribution_validate", block }),
  );
}

type PublicationState =
  | { status: "ready"; publication: PublicationStatus }
  | { status: "error"; message: string };

async function fetchPublicationStatus(connection: Connection): Promise<PublicationState> {
  try {
    return {
      status: "ready",
      publication: decodePublicationStatus(
        await connection.sendMessagePromise({ type: "ha_panel/distribution_status" }),
      ),
    };
  } catch (error) {
    return { status: "error", message: distributionError(error) };
  }
}

export function distributionPublication(connection: Connection) {
  return getCollection(
    connection,
    "_haPanel/distribution/status",
    fetchPublicationStatus,
    async (conn, store) => {
      const timer = setInterval(() => {
        void fetchPublicationStatus(conn).then((state) => store.setState(state, true));
      }, 60_000);
      return () => clearInterval(timer);
    },
  );
}
