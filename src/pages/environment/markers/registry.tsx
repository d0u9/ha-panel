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
import { formatValue } from "../../../binding/state";
import type { Binding } from "../../../core/entity";
import type { EntityReading } from "../usePlacedEntities";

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

// The one choice of icon for a reading, shared by floor plan markers and Room cards.
// Returns undefined when the reading's kind has no specific icon.
export function readingIcon(binding: Bound, size: number): ReactNode {
  const device = binding.metadata.deviceClass ?? "";
  if (binding.metadata.domain === "binary_sensor" && binding.kind === "binary") {
    const icons = Object.hasOwn(binaryIcons, device) ? binaryIcons[device] : defaultIcons;
    const Icon = icons[binding.value ? 1 : 0];
    return <Icon className="text-accent" size={size + 1} aria-hidden="true" />;
  }
  if (binding.metadata.domain !== "sensor" || !Object.hasOwn(sensorIcons, device)) return;
  const Icon = sensorIcons[device];
  return <Icon className="text-accent" aria-hidden="true" weight="duotone" size={size} />;
}

export const markerRenderers: Readonly<Record<string, MarkerRenderer>> = {
  sensor: (binding) => (
    <>
      {readingIcon(binding, 16)}
      {formatValue(binding.value, binding.metadata.unit)}
    </>
  ),
  binary_sensor: (binding) => readingIcon(binding, 16) ?? fallback(binding),
};

const fallback: MarkerRenderer = ({ value, metadata }) => formatValue(value, metadata.unit);

export function renderMarker(binding: Binding): ReactNode {
  if (!binding.ok) return <span className="alert-chip">?</span>;
  const domain = binding.metadata.domain ?? "";
  return (Object.hasOwn(markerRenderers, domain) ? markerRenderers[domain] : fallback)(binding);
}

// Floor plan badges show one primary and up to two secondary readings.
const visibleLimit = 3;

export function renderReadings(
  readings: readonly Pick<EntityReading, "id" | "binding" | "stateText">[],
  admin: boolean,
) {
  const [primary, ...secondary] = readings.slice(0, visibleLimit);
  const extra = readings.length - visibleLimit;
  function value({ binding, stateText }: Pick<EntityReading, "binding" | "stateText">) {
    return binding.ok || admin ? renderMarker(binding) : stateText;
  }
  if (!secondary.length) return value(primary);
  return (
    <>
      <span className="marker-reading-primary">
        {value(primary)}
        {extra > 0 && <span className="marker-reading-overflow">+{extra}</span>}
      </span>
      <span className="marker-reading-secondary">
        {secondary.map((reading) => (
          <span key={reading.id} className="inline-flex items-center gap-0.5">
            {value(reading)}
          </span>
        ))}
      </span>
    </>
  );
}
