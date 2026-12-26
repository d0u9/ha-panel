/** Whether this can name an entity of the home. */
export function isEntityId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 255 && /^[a-z0-9_]+\.[a-z0-9_]+$/.test(value);
}

export function entityDomain(id: string): string {
  return id.split(".", 1)[0];
}

export type StateValue =
  | { kind: "numeric"; value: number }
  /** `on` only for the states on and off, so that they can be told apart at a glance. */
  | { kind: "categorical"; value: string; on?: boolean }
  | { kind: "binary"; value: boolean };

/** Whether a value says on or off; undefined for every other one. */
export function isOn(value: StateValue): boolean | undefined {
  return value.kind === "binary"
    ? value.value
    : value.kind === "categorical"
      ? value.on
      : undefined;
}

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
  /** When its value last became another one. */
  changedAt?: number;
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
