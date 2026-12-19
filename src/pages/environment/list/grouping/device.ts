import labels from "../en.json";
import type { Grouping } from "./types";

export const device = {
  label: labels.device,
  registries: ["entities", "devices"],
  unassigned: labels.unassigned,
  keys(entity, { registries }) {
    const device = registries.device(entity.id);
    return device ? [device] : [];
  },
} satisfies Grouping;
