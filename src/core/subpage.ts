import type { ComponentType } from "react";

export interface PageViewProps {
  narrow: boolean;
}

export interface PageProps<T> extends PageViewProps {
  data: PageData<T>;
  reload?: () => Promise<PageData<T>>;
}

interface PageDefinition {
  id: string;
  title: string;
  adminOnly?: boolean;
  standalone?: boolean;
}

export interface DataSource<T> {
  id: string;
  dataFiles: readonly string[];
  validate(files: Record<string, unknown>): T;
}

export interface DataSubpage<T> extends PageDefinition, DataSource<T> {
  Component: ComponentType<PageProps<T>>;
}

interface StaticSubpage extends PageDefinition {
  Component: ComponentType<PageViewProps>;
  dataFiles?: undefined;
}

export type Subpage<T> = DataSubpage<T> | StaticSubpage;

export type PageData<T> =
  | { status: "loading" }
  | { status: "ready"; value: T; folder: URL; versions?: Readonly<Record<string, string>> }
  | { status: "error"; message: string };
