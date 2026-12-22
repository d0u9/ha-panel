export type StateValue =
  | { kind: "numeric"; value: number }
  | { kind: "categorical"; value: string }
  | { kind: "binary"; value: boolean };

export interface EntityMetadata {
  domain?: string;
  deviceClass?: string;
  unit?: string;
  mode: "binary" | "categorical" | "numeric" | "inferred";
}

export type Binding =
  | ({ ok: true; metadata: EntityMetadata } & StateValue)
  | { ok: false; issue: "missing" | "invalid" };

/** One entity the home has now. It is never changed: an update brings a new object. */
export interface Entity {
  id: string;
  name: string;
  metadata: EntityMetadata;
  binding: Binding;
  /** Its value as written, also when it is no usable reading; undefined when it cannot be shown. */
  text?: string;
  /** Whether the home itself has no value for it. */
  unavailable: boolean;
  /** Everything else the home tells about it, for display and for choosing among the names. */
  details: Readonly<Record<string, unknown>>;
  updatedAt?: number;
}

export type Entities = Readonly<Record<string, Entity>>;

export interface Automation {
  id: string;
  name: string;
  status: "enabled" | "disabled" | "broken";
  /** Null for one that never ran, undefined when unknown. */
  lastTriggered?: number | null;
}
