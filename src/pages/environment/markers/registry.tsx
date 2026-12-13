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

export const markerRenderers: Readonly<Record<string, MarkerRenderer>> = {
  sensor: ({ value, unit }) => formatValue(value, unit),
  binary_sensor: ({ state }) => {
    const device = state.attributes.device_class ?? "";
    const icons = Object.hasOwn(binaryIcons, device) ? binaryIcons[device] : defaultIcons;
    const Icon = icons[state.state === "on" ? 1 : 0];
    return <Icon size={24} aria-hidden="true" />;
  },
};

const fallback: MarkerRenderer = ({ state }) => state.state;

export function renderMarker(binding: Binding, id: string): ReactNode {
  if (!binding.ok) return "?";
  const domain = id.split(".", 1)[0];
  return (Object.hasOwn(markerRenderers, domain) ? markerRenderers[domain] : fallback)(binding, id);
}
