import type { Schema } from "../backend/distribution";
import { isRecord } from "../core/record";

export function resolveSchema(root: Schema, input: Schema): Schema {
  let current = input;
  const seen = new Set<string>();
  while (typeof current.$ref === "string" && current.$ref.startsWith("#/")) {
    if (seen.has(current.$ref)) break;
    seen.add(current.$ref);
    let target: unknown = root;
    for (const encoded of current.$ref.slice(2).split("/")) {
      const part = encoded.replaceAll("~1", "/").replaceAll("~0", "~");
      if (Array.isArray(target)) target = target[Number(part)];
      else target = isRecord(target) && Object.hasOwn(target, part) ? target[part] : undefined;
    }
    if (!isRecord(target)) break;
    current = target;
  }
  return current;
}

export function schemaProperties(schema: Schema): Record<string, Schema> {
  return isRecord(schema.properties)
    ? Object.fromEntries(
        Object.entries(schema.properties).filter((entry): entry is [string, Schema] =>
          isRecord(entry[1]),
        ),
      )
    : {};
}

export function schemaVariants(schema: Schema): Schema[] {
  const variants = schema.oneOf ?? schema.anyOf;
  return Array.isArray(variants) ? variants.filter(isRecord) : [];
}

export function schemaInitial(root: Schema, input: Schema): unknown {
  const schema = resolveSchema(root, input);
  if (Object.hasOwn(schema, "const")) return schema.const;
  if (Object.hasOwn(schema, "default")) return structuredClone(schema.default);
  if (schema.type === "object") {
    return Object.fromEntries(
      Object.entries(schemaProperties(schema))
        .filter(([key]) => Array.isArray(schema.required) && schema.required.includes(key))
        .map(([key, property]) => [key, schemaInitial(root, property)])
        .filter(([, value]) => value !== undefined),
    );
  }
  if (schema.type === "boolean") return false;
  if (schema.type === "array") return [];
  return undefined;
}
