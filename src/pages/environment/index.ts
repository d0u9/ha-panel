import { createElement } from "react";
import type { PageProps, Subpage } from "../../core/subpage";
import { Environment } from "./Environment";
import labels from "./en.json";
import { layoutFile, placeEntity, validate } from "./layout";
import type { Layout } from "./layout/model";
import { layoutSection } from "./transfer";

export const environment: Subpage<Layout | null> = {
  id: layoutSection,
  title: labels.title,
  Component: (props: PageProps<Layout | null>) =>
    createElement(Environment, { ...props, placeEntity }),
  dataFiles: [layoutFile],
  // No layout yet is a normal state: the page shows an empty canvas to start one.
  validate: (files) => (files[layoutFile] === undefined ? null : validate(files[layoutFile])),
};
