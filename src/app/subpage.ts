export interface Subpage<T> {
  id: string;
  title: string;
  element: string;
  dataFiles: string[];
  validate(files: Record<string, unknown>): T;
}

export type PageData<T> =
  | { status: "loading" }
  | { status: "ready"; value: T }
  | { status: "error"; message: string };
