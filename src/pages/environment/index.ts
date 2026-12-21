import { createElement } from "react";
import type { PageProps, Subpage } from "../../core/subpage";
import { Environment } from "./Environment";
import { layoutFile, placeEntity, validate } from "./layout";
import type { Layout } from "./layout/model";

export const environment: Subpage<Layout | null> = {
  id: "environment",
  title: "Environment",
  Component: (props: PageProps<Layout | null>) =>
    createElement(Environment, { ...props, placeEntity }),
  dataFiles: [layoutFile],
  // No layout yet is a normal state: the page shows an empty canvas to start one.
  validate: (files) => (files[layoutFile] === undefined ? null : validate(files[layoutFile])),
};
