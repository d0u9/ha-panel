import type { RegistryKind } from "../../../core/registry";
import { useRegistries } from "../../../data/use-registries";
import { useDeviceLinks } from "../../../ha/devices";
import { DeviceLinks } from "../../../theme/DeviceLinks";

const requiredRegistries: readonly RegistryKind[] = ["entities", "devices"];

/** The devices of these entities. */
export function DeviceSettings({ ids }: { ids: readonly string[] }) {
  const { model } = useRegistries(requiredRegistries);
  return <DeviceLinks devices={useDeviceLinks(model.devicesOf(ids))} />;
}
