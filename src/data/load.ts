import type { DataSource, PageData } from "../core/subpage";

export function dataUrl(folder: string, file = ""): URL {
  const base = new URL(folder, globalThis.location?.origin);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return new URL(file, base);
}

async function readFile(folder: URL, file: string, fetchFn: typeof fetch) {
  try {
    const response = await fetchFn(new URL(file, folder), { cache: "no-cache" });
    // An absent file is not an error: the subpage's validate decides what no data means.
    if (response.status === 404) return { file, value: undefined, version: null };
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const value: unknown = await (file.endsWith(".json") ? response.json() : response.text());
    return { file, value, version: response.headers.get("ETag") };
  } catch (error) {
    throw new FileError(`${file}: ${messageOf(error)}`);
  }
}

export async function loadPageData<T>(
  subpage: DataSource<T>,
  folder: string,
  fetchFn: typeof fetch,
): Promise<PageData<T>> {
  const files = subpage.dataFiles.join(", ");
  try {
    const base = dataUrl(folder);
    const entries = await Promise.all(
      subpage.dataFiles.map((file) => readFile(base, file, fetchFn)),
    );
    const versions = Object.fromEntries(
      entries.flatMap(({ file, version }) => (version ? [[file, version]] : [])),
    );
    return {
      status: "ready",
      value: subpage.validate(Object.fromEntries(entries.map(({ file, value }) => [file, value]))),
      folder: base,
      ...(Object.keys(versions).length ? { versions } : {}),
    };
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
