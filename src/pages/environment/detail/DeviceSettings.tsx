import { Settings } from "lucide-react";
import type { RegistryKind } from "../../../core/registry";
import { useRegistries } from "../../../data/use-registries";
import { devicePath } from "../../../ha/devices";
import { useUser } from "../../../ha/session";
import labels from "./en.json";

const requiredRegistries: readonly RegistryKind[] = ["entities", "devices"];

function DeviceLinks({ ids }: { ids: readonly string[] }) {
  const { model } = useRegistries(requiredRegistries);
  const devices = model.devicesOf(ids);
  const icon = <Settings size={17} aria-hidden="true" />;
  const control = "panel-control size-9 p-0";
  if (!devices.length) return null;
  if (devices.length === 1) {
    return (
      <a
        className={control}
        href={devicePath(devices[0].id)}
        aria-label={labels.deviceSettings}
        title={labels.deviceSettings}
      >
        {icon}
      </a>
    );
  }
  return (
    <details className="relative">
      <summary
        className={`${control} list-none`}
        aria-label={labels.deviceSettings}
        title={labels.deviceSettings}
      >
        {icon}
      </summary>
      <ul className="panel-card absolute right-0 z-10 mt-1 grid w-max max-w-60 gap-2 text-sm">
        {devices.map(({ id, name }) => (
          <li key={id}>
            <a className="wrap-anywhere text-accent hover:underline" href={devicePath(id)}>
              {name}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Links to Home Assistant's own page of each device; it opens these for administrators only. */
export function DeviceSettings({ ids }: { ids: readonly string[] }) {
  return useUser()?.admin ? <DeviceLinks ids={ids} /> : null;
}
