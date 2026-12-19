import labels from "../en.json";
import type { Grouping } from "./types";

export const byType = {
  label: labels.type,
  registries: [],
  unassigned: labels.noType,
  keys({ metadata }) {
    const id = metadata.deviceClass ?? metadata.domain;
    if (!id) return [];
    const words = id.replaceAll("_", " ");
    return [{ id, name: words.charAt(0).toLocaleUpperCase() + words.slice(1) }];
  },
} satisfies Grouping;
