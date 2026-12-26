import { roomRegistries } from "../../rooms";
import labels from "../en.json";
import type { Grouping } from "./types";

export const room = {
  label: labels.room,
  registries: roomRegistries,
  unassigned: labels.unassigned,
  keys(entity, { registries }) {
    const area = registries.area(entity.id);
    return area ? [area] : [];
  },
} satisfies Grouping;
