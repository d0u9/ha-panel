import { layoutFile } from "./layout";

export function downloadLayout(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = layoutFile;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function copyLayout(text: string, container: HTMLElement | null): Promise<void> {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }

  // A local HA instance can be served over HTTP, where Clipboard API is absent.
  if (!container) throw new Error("Clipboard unavailable");
  const field = document.createElement("textarea");
  field.value = text;
  field.style.position = "fixed";
  field.style.opacity = "0";
  container.append(field);
  field.select();
  try {
    if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
  } finally {
    field.remove();
  }
}
