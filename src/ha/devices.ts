import type { NamedReference } from "../core/reference";
import { useUser } from "./session";

/** Home Assistant's own page for one device; it opens it for administrators only. */
export function devicePath(id: string) {
  return `/config/devices/device/${encodeURIComponent(id)}`;
}

/** The pages of these devices that this user can open. */
export function useDeviceLinks(devices: readonly NamedReference[]) {
  const admin = useUser()?.admin === true;
  return admin ? devices.map(({ id, name }) => ({ name, href: devicePath(id) })) : [];
}
