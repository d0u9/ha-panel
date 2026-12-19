import {
  BatteryFullIcon,
  DropIcon,
  GaugeIcon,
  type Icon as SensorIcon,
  ThermometerIcon,
} from "@phosphor-icons/react";
import {
  AppWindow,
  CircleCheck,
  CircleOff,
  DoorClosed,
  DoorOpen,
  type LucideIcon,
  PanelTopOpen,
  Radar,
  ScanLine,
} from "lucide-react";
import type { ReactNode } from "react";
import { type Binding, formatValue } from "../../../binding/state";
import type { PlacedEntity } from "../usePlacedEntities";

type Bound = Extract<Binding, { ok: true }>;
type MarkerRenderer = (binding: Bound) => ReactNode;
type BinaryIcons = readonly [off: LucideIcon, on: LucideIcon];

const motionIcons = [ScanLine, Radar] as const;
const binaryIcons: Record<string, BinaryIcons> = {
  door: [DoorClosed, DoorOpen],
  window: [AppWindow, PanelTopOpen],
  motion: motionIcons,
  occupancy: motionIcons,
};
const defaultIcons: BinaryIcons = [CircleOff, CircleCheck];

const sensorIcons: Readonly<Record<string, SensorIcon>> = {
  temperature: ThermometerIcon,
  humidity: DropIcon,
  pressure: GaugeIcon,
  atmospheric_pressure: GaugeIcon,
  battery: BatteryFullIcon,
};

export const markerRenderers: Readonly<Record<string, MarkerRenderer>> = {
  sensor: ({ metadata, value }) => {
    const device = metadata.deviceClass ?? "";
    const Icon = Object.hasOwn(sensorIcons, device) ? sensorIcons[device] : undefined;
    return (
      <>
        {Icon && <Icon className="text-accent" aria-hidden="true" weight="duotone" size={16} />}
        {formatValue(value, metadata.unit)}
      </>
    );
  },
  binary_sensor: (binding) => {
    if (binding.kind !== "binary") return fallback(binding);
    const device = binding.metadata.deviceClass ?? "";
    const icons = Object.hasOwn(binaryIcons, device) ? binaryIcons[device] : defaultIcons;
    const Icon = icons[binding.value ? 1 : 0];
    return <Icon className="text-accent" size={17} aria-hidden="true" />;
  },
};

const fallback: MarkerRenderer = ({ value, metadata }) => formatValue(value, metadata.unit);

export function renderMarker(binding: Binding): ReactNode {
  if (!binding.ok) return "?";
  const domain = binding.metadata.domain ?? "";
  return (Object.hasOwn(markerRenderers, domain) ? markerRenderers[domain] : fallback)(binding);
}

// Floor plan badges show one primary and up to two secondary readings.
const visibleLimit = 3;

export function renderReadings(
  readings: readonly Pick<PlacedEntity, "id" | "binding" | "stateText">[],
  admin: boolean,
) {
  const [primary, ...secondary] = readings.slice(0, visibleLimit);
  const extra = readings.length - visibleLimit;
  function value({ binding, stateText }: Pick<PlacedEntity, "binding" | "stateText">) {
    return binding.ok || admin ? renderMarker(binding) : stateText;
  }
  if (!secondary.length) return value(primary);
  return (
    <>
      <span className="inline-flex items-center gap-1 text-sm font-semibold leading-tight">
        {value(primary)}
        {extra > 0 && (
          <span className="rounded-control bg-panel px-1.5 py-0.5 text-micro text-muted">
            +{extra}
          </span>
        )}
      </span>
      <span className="flex items-center gap-2 text-caption font-medium leading-tight text-muted">
        {secondary.map((reading) => (
          <span key={reading.id} className="inline-flex items-center gap-0.5">
            {value(reading)}
          </span>
        ))}
      </span>
    </>
  );
}
