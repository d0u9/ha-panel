import type { DataSubpage, PageData } from "../core/subpage";

export function dataUrl(folder: string, file = ""): URL {
  const base = new URL(folder, globalThis.location?.origin);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return new URL(file, base);
}

async function readFile(folder: URL, file: string, fetchFn: typeof fetch) {
  try {
    const response = await fetchFn(new URL(file, folder), { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const value: unknown = await (file.endsWith(".json") ? response.json() : response.text());
    return [file, value] as const;
  } catch (error) {
    throw new FileError(`${file}: ${messageOf(error)}`);
  }
}

export async function loadPageData<T>(
  subpage: DataSubpage<T>,
  folder: string | undefined,
  fetchFn: typeof fetch,
): Promise<PageData<T>> {
  const files = subpage.dataFiles.join(", ");
  if (!folder?.trim()) {
    return { status: "error", message: `Missing panel.config.${subpage.id}.data for ${files}.` };
  }

  try {
    const base = dataUrl(folder);
    const entries = await Promise.all(
      subpage.dataFiles.map((file) => readFile(base, file, fetchFn)),
    );
    return { status: "ready", value: subpage.validate(Object.fromEntries(entries)), folder: base };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof FileError ? error.message : `${files}: ${messageOf(error)}`,
    };
  }
}

class FileError extends Error {}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
