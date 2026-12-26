export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  try {
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export function downloadText(text: string, filename: string, mime: string): void {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

/**
 * Name an export so that a list of them sorts by age: ha-panel-config-2026-12-26-150000-1a2b3c4.zip.
 * The time is the browser's local time; the last part names the commit the panel was built from.
 */
export function exportName(subject: string, version: string, at: Date): string {
  // toISOString() writes UTC, so the time is shifted by the offset to read as local time.
  const local = new Date(at.getTime() - at.getTimezoneOffset() * 60_000);
  const time = local.toISOString().slice(0, 19).replace("T", "-").replaceAll(":", "");
  return `ha-panel-${subject}-${time}-${version.split(/[-+]/).at(-1)}.zip`;
}
