import { afterEach, expect, it, vi } from "vitest";
import { environment } from "../src/pages/environment";
import { createLayout } from "../src/pages/environment/transfer";

afterEach(() => vi.unstubAllGlobals());

it("treats an absent layout as no layout yet", () => {
  expect(environment.dataFiles && environment.validate({ "layout.json": undefined })).toBeNull();
});

it("saves an uploaded floor plan with a first, empty layout", async () => {
  vi.stubGlobal("createImageBitmap", async () => ({ width: 40, height: 30, close: () => {} }));
  const image = new File(["png"], "House Plan.PNG", { type: "image/png" });
  const saveSection = vi.fn(async (_files: Readonly<Record<string, Blob>>) => "v1");
  await expect(createLayout(saveSection, image)).resolves.toBe("v1");
  const files = saveSection.mock.calls[0][0];
  expect(files["plan.png"]).toBe(image);
  expect(JSON.parse(await files["layout.json"].text())).toEqual({
    floorplan: { file: "plan.png", width: 40, height: 30 },
    items: [],
  });
});

it("refuses a file that is not an image", async () => {
  const saveSection = vi.fn();
  await expect(
    createLayout(saveSection, new File(["x"], "notes.txt", { type: "text/plain" })),
  ).rejects.toThrow("Choose an image file.");
  expect(saveSection).not.toHaveBeenCalled();
});
