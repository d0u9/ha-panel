import type { NamedReference } from "../core/reference";
import { useUser } from "./session";

/** Home Assistant's own page for one device; it opens it for administrators only. */
export function devicePath(id: string) {
  return `/config/devices/device/${encodeURIComponent(id)}`;
}

/** Home Assistant's dialog with the settings of one entity, over its list of entities. */
export function entityPath(id: string) {
  const query = new URLSearchParams({ "more-info-entity-id": id, "more-info-view": "settings" });
  return `/config/entities?${query}`;
}

/** The pages of these devices that this user can open. */
export function useDeviceLinks(devices: readonly NamedReference[]) {
  const admin = useUser()?.admin === true;
  return admin ? devices.map(({ id, name }) => ({ name, href: devicePath(id) })) : [];
}
