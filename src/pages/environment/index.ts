import type { Subpage } from "../../core/subpage";
import { Environment } from "./Environment";
import { type Layout, layoutFile, validate } from "./layout";

export const environment: Subpage<Layout> = {
  id: "environment",
  title: "Environment",
  Component: Environment,
  dataFiles: [layoutFile],
  validate: (files) => validate(files[layoutFile]),
};
