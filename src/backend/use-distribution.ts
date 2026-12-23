import { useMemo, useSyncExternalStore } from "react";
import type { Channel } from "../core/channel";
import { messageOf } from "../core/error";
import { notConnected, useChannel } from "../ha/channel";
import { askCatalog, askPublication, askValidation } from "./api";
import {
  type DistributionCatalog,
  decodeCatalog,
  decodePublicationStatus,
  decodeValidation,
  type NativeDistribution,
  type PublicationStatus,
} from "./distribution";
import text from "./en.json";

const publicationRefresh = 60_000;
const loading = { status: "loading" } as const;
const disconnected = { status: "error", message: notConnected } as const;

type Failed = { status: "error"; message: string };
type CatalogState = { status: "ready"; catalog: DistributionCatalog } | Failed;
type PublicationState = { status: "ready"; publication: PublicationStatus } | Failed;

export function distributionError(error: unknown): string {
  return messageOf(error, text.n8nFailed);
}

function failed(error: unknown): Failed {
  return { status: "error", message: distributionError(error) };
}

function sharedCatalog(channel: Channel) {
  const load = (): Promise<CatalogState> =>
    askCatalog(channel)
      .then((value) => ({ status: "ready" as const, catalog: decodeCatalog(value) }))
      .catch(failed);
  return channel.shared("distribution/schema", load, async () => () => {});
}

function sharedPublication(channel: Channel) {
  const load = (): Promise<PublicationState> =>
    askPublication(channel)
      .then((value) => ({ status: "ready" as const, publication: decodePublicationStatus(value) }))
      .catch(failed);
  return channel.shared("distribution/status", load, async (publish) => {
    const timer = setInterval(() => void load().then(publish), publicationRefresh);
    return () => clearInterval(timer);
  });
}

export function useDistribution() {
  const channel = useChannel();
  const catalog = useMemo(() => (channel ? sharedCatalog(channel) : undefined), [channel]);
  const publications = useMemo(() => (channel ? sharedPublication(channel) : undefined), [channel]);
  const data = useSyncExternalStore(
    (notify) => catalog?.subscribe(notify) ?? (() => {}),
    () => catalog?.state ?? (channel ? loading : disconnected),
  );
  const publication = useSyncExternalStore(
    (notify) => publications?.subscribe(notify) ?? (() => {}),
    () => publications?.state ?? (channel ? loading : disconnected),
  );
  return {
    data,
    publication,
    refresh() {
      void catalog?.refresh();
      void publications?.refresh();
    },
    async validate(block: NativeDistribution) {
      if (!channel) throw new Error(disconnected.message);
      return decodeValidation(await askValidation(channel, block));
    },
  };
}
