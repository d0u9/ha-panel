import { createElement } from "react";
import type { PageProps, Subpage } from "../../core/subpage";
import { Environment } from "./Environment";
import { layoutFile, placeEntity, validate } from "./layout";
import type { Layout } from "./layout/model";

export const environment: Subpage<Layout> = {
  id: "environment",
  title: "Environment",
  Component: (props: PageProps<Layout>) => createElement(Environment, { ...props, placeEntity }),
  dataFiles: [layoutFile],
  validate: (files) => validate(files[layoutFile]),
};
