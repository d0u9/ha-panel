import { Settings } from "lucide-react";
import labels from "./en.json";

export interface DeviceLink {
  name: string;
  href: string;
}

/** A button to Home Assistant's page of a device; with several devices it lists them, with none it is absent. */
export function DeviceLinks({ devices }: { devices: readonly DeviceLink[] }) {
  const icon = <Settings size={17} aria-hidden="true" />;
  const control = "panel-control size-9 shrink-0 p-0";
  const label = labels.deviceSettings;
  if (!devices.length) return null;
  if (devices.length === 1) {
    return (
      <a className={control} href={devices[0].href} aria-label={label} title={label}>
        {icon}
      </a>
    );
  }
  return (
    <details className="relative">
      <summary className={`${control} list-none`} aria-label={label} title={label}>
        {icon}
      </summary>
      <ul className="panel-card absolute right-0 z-10 mt-1 grid w-max max-w-60 gap-2 text-sm">
        {devices.map(({ href, name }) => (
          <li key={href}>
            <a className="wrap-anywhere text-accent hover:underline" href={href}>
              {name}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
