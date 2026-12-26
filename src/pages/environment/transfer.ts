import { downloadBlob, exportName } from "../../core/download";
import type { PageData } from "../../core/subpage";
import { panelVersion } from "../../core/version";
import { exportLayout, layoutFile } from "./adapters/homedash";
import labels from "./editor/en.json";
import type { Layout } from "./layout/model";

/** The store section, also the subpage ID, that holds the layout. */
export const layoutSection = "environment";

/** Download the saved section, with its floor plan, as the zip the configuration repository deploys. */
export async function downloadSection(
  exportPackage: (section: string) => Promise<Blob>,
  section: string,
) {
  downloadBlob(await exportPackage(section), exportName(section, panelVersion, new Date()));
}

export function layoutVersion(data: PageData<unknown>) {
  return data.status === "ready" ? data.versions?.[layoutFile] : undefined;
}

export async function persistLayout(
  save: (file: string, text: string, version: string) => Promise<string>,
  layout: Layout,
  version: string,
) {
  return save(layoutFile, exportLayout(layout), version);
}

const extension = /\.([A-Za-z0-9]+)$/;

/** Name, size and first layout for an uploaded floor plan image. */
export async function firstLayout(image: File): Promise<Layout> {
  const suffix = extension.exec(image.name)?.[1]?.toLowerCase();
  if (!image.type.startsWith("image/") || !suffix) throw new Error(labels.chooseImage);
  const bitmap = await createImageBitmap(image);
  const { width, height } = bitmap;
  bitmap.close();
  return { image: { file: `plan.${suffix}`, width, height }, markers: [] };
}

export async function createLayout(
  saveSection: (files: Readonly<Record<string, Blob>>) => Promise<string>,
  image: File,
) {
  const layout = await firstLayout(image);
  const text = new Blob([exportLayout(layout)], { type: "application/json" });
  return saveSection({ [layout.image.file]: image, [layoutFile]: text });
}
