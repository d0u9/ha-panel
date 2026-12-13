import {
  AppWindow,
  Battery,
  CircleCheck,
  CircleOff,
  DoorClosed,
  DoorOpen,
  Droplet,
  type LucideIcon,
  PanelTopOpen,
  Radar,
  ScanLine,
  Thermometer,
} from "lucide-react";
import type { ReactNode } from "react";
import { type Binding, formatValue } from "../../../binding/state";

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

const sensorIcons: Readonly<Record<string, LucideIcon>> = {
  temperature: Thermometer,
  humidity: Droplet,
  battery: Battery,
};

export const markerRenderers: Readonly<Record<string, MarkerRenderer>> = {
  sensor: ({ state, value, unit }) => {
    const device = state.attributes.device_class ?? "";
    const Icon = Object.hasOwn(sensorIcons, device) ? sensorIcons[device] : undefined;
    return (
      <>
        {Icon && <Icon className="text-accent" aria-hidden="true" size={13} />}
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
