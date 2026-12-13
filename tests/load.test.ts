import { afterEach, expect, it, vi } from "vitest";
import type { DataSubpage } from "../src/core/subpage";
import { loadPageData } from "../src/data/load";

const subpage: DataSubpage<unknown> = {
  id: "example",
  title: "Example",
  Component: () => null,
  dataFiles: ["layout.json", "image.svg"],
  validate: (files) => files,
};
const folder = "https://example.test/layout";
const noFetch = vi.fn<typeof fetch>();

afterEach(() => vi.unstubAllGlobals());

it("loads JSON and text from the configured folder", async () => {
  vi.stubGlobal("location", { origin: "https://example.test" });
  const fetchFn = vi.fn<typeof fetch>();
  fetchFn.mockResolvedValueOnce(Response.json({ markers: {} }));
  fetchFn.mockResolvedValueOnce(new Response("<svg/>"));
  await expect(loadPageData(subpage, "/layout", fetchFn)).resolves.toEqual({
    status: "ready",
    value: { "layout.json": { markers: {} }, "image.svg": "<svg/>" },
    folder: new URL("https://example.test/layout/"),
  });
  expect(fetchFn.mock.calls.map(([url]) => String(url))).toEqual([
    "https://example.test/layout/layout.json",
    "https://example.test/layout/image.svg",
  ]);
});

it("names the missing file on HTTP 404", async () => {
  const fetchFn = vi.fn<typeof fetch>();
  fetchFn.mockResolvedValueOnce(Response.json({}));
  fetchFn.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(loadPageData(subpage, folder, fetchFn)).resolves.toEqual({
    status: "error",
    message: "image.svg: HTTP 404",
  });
});

it("names the file containing invalid JSON", async () => {
  await expect(loadPageData(subpage, folder, async () => new Response("{"))).resolves.toMatchObject(
    {
      status: "error",
      message: expect.stringContaining("layout.json"),
    },
  );
});

it("reports validation failures with the input file name", async () => {
  const invalid = {
    ...subpage,
    dataFiles: ["layout.json"],
    validate() {
      throw new Error("Invalid layout");
    },
  };
  await expect(loadPageData(invalid, folder, async () => Response.json({}))).resolves.toEqual({
    status: "error",
    message: "layout.json: Invalid layout",
  });
});

it("reports a missing config section without fetching", async () => {
  await expect(loadPageData(subpage, undefined, noFetch)).resolves.toMatchObject({
    status: "error",
    message: expect.stringContaining("panel.config.example.data"),
  });
  expect(noFetch).not.toHaveBeenCalled();
});
