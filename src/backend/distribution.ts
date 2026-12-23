import { isRecord } from "../core/record";

export type Schema = Record<string, unknown>;
export type NativeDistribution = Record<string, unknown> & {
  selections: Record<string, unknown>;
  outputs: Record<string, unknown>;
  rules: Record<string, unknown>;
};

export interface SelectorField {
  operators: string[];
  value: Schema;
  item?: Schema;
}

export interface OutputContract {
  record: string;
  settings: Schema;
  message: Schema;
}

export interface OutputDefinition {
  declaration: Schema;
  dials?: string[];
  contracts: Record<string, OutputContract>;
}

export interface DistributionCatalog {
  scope: string;
  publication: string;
  structure: Schema;
  fields: Record<string, SelectorField>;
  attributePath: SelectorField & { prefix: string };
  outputs: Record<string, OutputDefinition>;
}

export interface ValidationResult {
  scope: string;
  valid: boolean;
  revision: string;
  errors: { path: (string | number)[]; code: string; message: string }[];
}

export function distributionBlock(value: unknown): NativeDistribution {
  if (
    !isRecord(value) ||
    !isRecord(value.selections) ||
    !isRecord(value.outputs) ||
    !isRecord(value.rules)
  )
    throw new Error("Expected a native distribution block with selections, outputs and rules.");
  return value as NativeDistribution;
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function field(value: unknown): SelectorField {
  if (
    !isRecord(value) ||
    !strings(value.operators) ||
    !isRecord(value.value) ||
    (value.item !== undefined && !isRecord(value.item))
  )
    throw new Error("Invalid selector schema.");
  return { operators: value.operators, value: value.value, item: value.item };
}

function output(value: unknown): OutputDefinition {
  if (!isRecord(value) || !isRecord(value.declaration) || !isRecord(value.contracts))
    throw new Error("Invalid output schema.");
  if (value.dials !== undefined && !strings(value.dials)) throw new Error("Invalid dial list.");
  const contracts = Object.fromEntries(
    Object.entries(value.contracts).map(([id, contract]) => {
      if (
        !isRecord(contract) ||
        typeof contract.record !== "string" ||
        !isRecord(contract.settings) ||
        !isRecord(contract.message)
      )
        throw new Error("Invalid message contract.");
      return [
        id,
        { record: contract.record, settings: contract.settings, message: contract.message },
      ];
    }),
  );
  return { declaration: value.declaration, dials: value.dials, contracts };
}

export function decodeCatalog(value: unknown): DistributionCatalog {
  if (
    !isRecord(value) ||
    typeof value.scope !== "string" ||
    typeof value.publication !== "string" ||
    !isRecord(value.distribution) ||
    !isRecord(value.records) ||
    !isRecord(value.outputs)
  )
    throw new Error("Invalid n8n catalog.");
  const record = value.records[value.scope];
  if (
    !isRecord(record) ||
    !isRecord(record.fields) ||
    !isRecord(record.attributePath) ||
    typeof record.attributePath.prefix !== "string"
  )
    throw new Error("Invalid HA record schema.");
  return {
    scope: value.scope,
    publication: value.publication,
    structure: value.distribution,
    fields: Object.fromEntries(
      Object.entries(record.fields).map(([path, schema]) => [path, field(schema)]),
    ),
    attributePath: { ...field(record.attributePath), prefix: record.attributePath.prefix },
    outputs: Object.fromEntries(
      Object.entries(value.outputs).map(([id, definition]) => [id, output(definition)]),
    ),
  };
}

export function decodeValidation(value: unknown): ValidationResult {
  if (
    !isRecord(value) ||
    typeof value.scope !== "string" ||
    typeof value.valid !== "boolean" ||
    typeof value.revision !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.revision) ||
    !Array.isArray(value.errors)
  )
    throw new Error("Invalid validation response.");
  const errors = value.errors.map((error) => {
    if (
      !isRecord(error) ||
      !Array.isArray(error.path) ||
      !error.path.every((part) => typeof part === "string" || typeof part === "number") ||
      typeof error.code !== "string" ||
      typeof error.message !== "string"
    )
      throw new Error("Invalid validation error.");
    return { path: error.path, code: error.code, message: error.message };
  });
  if (value.valid !== (errors.length === 0)) throw new Error("Inconsistent validation response.");
  return { scope: value.scope, valid: value.valid, revision: value.revision, errors };
}

export interface PublicationRuleStatus {
  rule: string;
  status: string;
  configuration: string;
  publishedRevision: string | null;
  publishedAt: number | null;
  count?: number;
  unresolved?: number;
  error?: string;
}

export interface PublicationStatus {
  scope: string;
  status: string;
  configuration: string | null;
  activeRevision: string | null;
  /** In milliseconds. */
  observedAt: number | null;
  errors: string[];
  rules: PublicationRuleStatus[];
}

export function activePublicationRules(publication: PublicationStatus): PublicationRuleStatus[] {
  return publication.rules.filter((rule) => rule.configuration === publication.activeRevision);
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function decodeRuleStatus(value: unknown): PublicationRuleStatus {
  if (
    !isRecord(value) ||
    typeof value.rule !== "string" ||
    typeof value.status !== "string" ||
    typeof value.configuration !== "string" ||
    !nullableString(value.publishedRevision) ||
    !(
      value.publishedAt === null ||
      (typeof value.publishedAt === "number" && Number.isFinite(value.publishedAt))
    )
  )
    throw new Error("Invalid rule publication status.");
  return {
    rule: value.rule,
    status: value.status,
    configuration: value.configuration,
    publishedRevision: value.publishedRevision,
    publishedAt: value.publishedAt,
    count: typeof value.count === "number" ? value.count : undefined,
    unresolved: typeof value.unresolved === "number" ? value.unresolved : undefined,
    error: typeof value.error === "string" ? value.error : undefined,
  };
}

export function decodePublicationStatus(value: unknown): PublicationStatus {
  const observed = isRecord(value) ? value.observedAt : undefined;
  const observedAt = typeof observed === "string" ? Date.parse(observed) : null;
  if (
    !isRecord(value) ||
    typeof value.scope !== "string" ||
    typeof value.status !== "string" ||
    !nullableString(value.configuration) ||
    !nullableString(value.activeRevision) ||
    !nullableString(value.observedAt) ||
    Number.isNaN(observedAt) ||
    !Array.isArray(value.errors) ||
    !Array.isArray(value.rules)
  )
    throw new Error("Invalid n8n publication status.");
  const errors = value.errors.map((issue) => {
    if (!isRecord(issue) || typeof issue.message !== "string")
      throw new Error("Invalid publication issue.");
    return issue.message;
  });
  return {
    scope: value.scope,
    status: value.status,
    configuration: value.configuration,
    activeRevision: value.activeRevision,
    observedAt,
    errors,
    rules: value.rules.map(decodeRuleStatus),
  };
}
