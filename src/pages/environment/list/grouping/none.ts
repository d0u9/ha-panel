import labels from "../en.json";
import type { Grouping } from "./types";

export const none = {
  label: labels.none,
  registries: [],
  unassigned: "",
  keys: () => [{ id: "all", name: "" }],
} satisfies Grouping;
