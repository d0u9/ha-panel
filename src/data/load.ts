import type { PageData, Subpage } from "../core/subpage";

export function dataUrl(folder: string, file: string): URL {
  const base = new URL(folder, globalThis.location?.origin);
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  return new URL(file, base);
}

async function readFile(folder: string, file: string, fetchFn: typeof fetch) {
  try {
    const response = await fetchFn(dataUrl(folder, file), { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const value: unknown = await (file.endsWith(".json") ? response.json() : response.text());
    return [file, value] as const;
  } catch (error) {
    throw new Error(`${file}: ${messageOf(error)}`);
  }
}

export async function loadPageData<T>(
  subpage: Subpage<T>,
  folder: string | undefined,
  fetchFn: typeof fetch,
): Promise<PageData<T>> {
  const files = subpage.dataFiles.join(", ");
  if (!folder?.trim()) {
    return { status: "error", message: `Missing panel.config.${subpage.id}.data for ${files}.` };
  }

  try {
    const entries = await Promise.all(
      subpage.dataFiles.map((file) => readFile(folder, file, fetchFn)),
    );
    return { status: "ready", value: validateWith(subpage, Object.fromEntries(entries)) };
  } catch (error) {
    return { status: "error", message: messageOf(error) };
  }
}

function validateWith<T>(subpage: Subpage<T>, files: Record<string, unknown>): T {
  try {
    return subpage.validate(files);
  } catch (error) {
    throw new Error(`${subpage.dataFiles.join(", ")}: ${messageOf(error)}`);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
