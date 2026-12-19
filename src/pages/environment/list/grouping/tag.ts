import labels from "../en.json";
import type { Grouping } from "./types";

export const tag = {
  label: labels.tag,
  registries: ["entities", "devices", "areas", "labels"],
  unassigned: labels.unlabelled,
  keys(entity, { registries }) {
    return registries.tags(entity.id);
  },
} satisfies Grouping;
