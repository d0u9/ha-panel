import type { Connection } from "home-assistant-js-websocket";
import { afterEach, expect, it, vi } from "vitest";
import { panelFiles } from "../src/backend/api";
import { sharedPageData } from "../src/backend/panel-data";
import type { Channel } from "../src/core/channel";
import { createChannel } from "../src/ha/channel";

afterEach(() => vi.unstubAllGlobals());

const page = { id: "example", dataFiles: ["a.json"], validate: (files: object) => files };

it("loads page data again only when its own section was saved, over an invented channel", async () => {
  vi.stubGlobal("location", { origin: "https://example.test" });
  let saved: (content: unknown) => void = () => {};
  const request = vi.fn(async () => Response.json({ revision: request.mock.calls.length }));
  const published: unknown[] = [];
  const channel: Channel = {
    request,
    ask: vi.fn(),
    async listen(message, receive) {
      expect(message).toEqual({ type: "ha_panel/subscribe" });
      saved = receive;
      return () => {};
    },
    shared(_key, _load, follow) {
      void follow((value) => published.push(value));
      return { state: undefined, refresh: async () => {}, subscribe: () => () => {} };
    },
  };
  sharedPageData(channel, page);
  await vi.waitFor(() => expect(published).toHaveLength(1));
  saved({ section: "other" });
  saved({ section: "example" });
  await vi.waitFor(() => expect(published).toHaveLength(2));
  expect(request).toHaveBeenCalledTimes(2);
  expect(published[1]).toMatchObject({ status: "ready", value: { "a.json": { revision: 2 } } });
});

it("explains why a question to the backend was refused", async () => {
  const refused = { code: "n8n_unavailable", message: "n8n is not configured." };
  const connection = { sendMessagePromise: () => Promise.reject(refused) };
  const channel = createChannel(connection as unknown as Connection, () => undefined);
  await expect(channel.ask({ type: "ha_panel/example" })).rejects.toThrow("n8n is not configured.");
  await expect(channel.request("/api/ha_panel/export")).rejects.toThrow("authentication");
});

it("reports a save as failed while disconnected and names a stale revision", async () => {
  vi.stubGlobal("location", { origin: "https://example.test" });
  const folder = new URL("https://example.test/api/ha_panel/example/");
  await expect(panelFiles(undefined).save(folder, "a.json", "{}", '"1"')).rejects.toThrow(
    "not connected",
  );
  const stale = { request: async () => new Response(null, { status: 412 }) };
  await expect(
    panelFiles(stale as unknown as Channel).save(folder, "a.json", "{}", '"1"'),
  ).rejects.toThrow("Configuration changed");
});

it("says why a kept copy could not be deleted", async () => {
  const answer = (response: Response) =>
    panelFiles({ request: async () => response } as unknown as Channel).conflict("a", "0", true);
  await expect(answer(new Response("Read-only.", { status: 500 }))).rejects.toThrow("Read-only.");
  await expect(answer(new Response("", { status: 404 }))).rejects.toThrow("404");
});
