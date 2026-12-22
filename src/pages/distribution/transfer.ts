import { parseDocument, stringify } from "yaml";
import { distributionBlock, type NativeDistribution } from "../../backend/distribution";
import { downloadText } from "../../core/download";
import { isRecord } from "../../core/record";

export type DistributionFormat = "yaml" | "json";

export interface ImportedDistribution {
  block: NativeDistribution;
  instance: string;
  sourceFile: string;
  format: DistributionFormat;
}

export interface ImportProvenance {
  instance: string;
  sourceFile: string;
  importedRevision: string;
}

function jsonDocument(text: string, format: DistributionFormat): unknown {
  const document = parseDocument(text, { uniqueKeys: true });
  if (document.errors.length || document.warnings.length)
    throw new Error(document.errors[0]?.message ?? document.warnings[0]?.message);
  if (format === "json") JSON.parse(text);
  return JSON.parse(
    JSON.stringify(document.toJS({ mapAsMap: true }), (_, value) => {
      if (value instanceof Map) {
        if ([...value.keys()].some((key) => typeof key !== "string"))
          throw new Error("Distribution mapping keys must be strings.");
        return Object.fromEntries(value);
      }
      if (typeof value === "number" && !Number.isFinite(value))
        throw new Error("Distribution values must be valid JSON.");
      return value;
    }),
  );
}

export function importDistribution(content: string, filename: string): ImportedDistribution {
  const format = filename.toLowerCase().endsWith(".json") ? "json" : "yaml";
  const value = jsonDocument(content, format);
  const values = isRecord(value) && isRecord(value.values) ? value.values : undefined;
  const instanceFile = values && Object.hasOwn(values, "distribution");
  return {
    block: distributionBlock(instanceFile ? values.distribution : value),
    instance: instanceFile && isRecord(value) && typeof value.id === "string" ? value.id : "",
    sourceFile: filename,
    format,
  };
}

export function serializeDistribution(block: NativeDistribution, format: DistributionFormat) {
  return format === "json" ? `${JSON.stringify(block, null, 2)}\n` : stringify(block);
}

export function exportDistribution(block: NativeDistribution, format: DistributionFormat) {
  downloadText(
    serializeDistribution(block, format),
    `distribution.${format}`,
    format === "json" ? "application/json" : "application/yaml",
  );
}

export function exportProvenance(provenance: ImportProvenance) {
  downloadText(
    `${JSON.stringify(provenance, null, 2)}\n`,
    "distribution-import.json",
    "application/json",
  );
}
