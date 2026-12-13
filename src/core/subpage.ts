import type { ComponentType } from "react";

export interface PageProps<T> {
  data: PageData<T>;
  narrow: boolean;
}

export interface Subpage<T> {
  id: string;
  title: string;
  Component: ComponentType<PageProps<T>>;
  dataFiles: string[];
  validate(files: Record<string, unknown>): T;
}

export type PageData<T> =
  | { status: "loading" }
  | { status: "ready"; value: T; folder: URL }
  | { status: "error"; message: string };
