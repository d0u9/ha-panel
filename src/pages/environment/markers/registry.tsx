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
type MarkerRenderer = (binding: Bound, entityId: string) => ReactNode;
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
  sensor: ({ state, value, unit }) => {
    const device = state.attributes.device_class ?? "";
    const Icon = Object.hasOwn(sensorIcons, device) ? sensorIcons[device] : undefined;
    return (
      <>
        {Icon && <Icon className="text-accent" aria-hidden="true" weight="duotone" size={16} />}
        {formatValue(value, unit)}
      </>
    );
  },
  binary_sensor: ({ state }) => {
    const device = state.attributes.device_class ?? "";
    const icons = Object.hasOwn(binaryIcons, device) ? binaryIcons[device] : defaultIcons;
    const Icon = icons[state.state === "on" ? 1 : 0];
    return <Icon className="text-accent" size={17} aria-hidden="true" />;
  },
};

const fallback: MarkerRenderer = ({ state }) => state.state;

export function renderMarker(binding: Binding, id: string): ReactNode {
  if (!binding.ok) return "?";
  const domain = id.split(".", 1)[0];
  return (Object.hasOwn(markerRenderers, domain) ? markerRenderers[domain] : fallback)(binding, id);
}

// Floor plan badges show one primary and up to two secondary readings.
const visibleLimit = 3;

export function renderReadings(readings: readonly PlacedEntity[], admin: boolean) {
  const [primary, ...secondary] = readings.slice(0, visibleLimit);
  const extra = readings.length - visibleLimit;
  function value({ binding, id, stateText }: PlacedEntity) {
    return binding.ok || admin ? renderMarker(binding, id) : stateText;
  }
  if (!secondary.length) return value(primary);
  return (
    <>
      <span className="inline-flex items-center gap-1 text-sm font-semibold leading-tight">
        {value(primary)}
        {extra > 0 && (
          <span className="rounded-full bg-panel px-1.5 py-0.5 text-[10px] text-muted">
            +{extra}
          </span>
        )}
      </span>
      <span className="flex items-center gap-2 text-[11px] font-medium leading-tight text-muted">
        {secondary.map((reading) => (
          <span key={reading.id} className="inline-flex items-center gap-0.5">
            {value(reading)}
          </span>
        ))}
      </span>
    </>
  );
}
