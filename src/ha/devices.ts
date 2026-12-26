/** Home Assistant's own page for one device; it opens it for administrators only. */
export function devicePath(id: string) {
  return `/config/devices/device/${encodeURIComponent(id)}`;
}
