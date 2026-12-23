import type { DistributionCatalog, NativeDistribution } from "../../backend/distribution";
import { isRecord } from "../../core/record";
import text from "./en.json";

export type Collection = "selections" | "outputs" | "rules";
export type Entry = Record<string, unknown>;

export function entryAt(entries: Record<string, unknown>, id: unknown): Entry | undefined {
  if (typeof id !== "string" || !Object.hasOwn(entries, id)) return undefined;
  const value = entries[id];
  return isRecord(value) ? value : undefined;
}

/** The contracts of one output type that take the records this page edits; none for an unknown type. */
export function usableContracts(catalog: DistributionCatalog, type: unknown) {
  if (typeof type !== "string" || !Object.hasOwn(catalog.outputs, type)) return [];
  const { contracts } = catalog.outputs[type];
  return Object.keys(contracts).filter((id) => contracts[id].record === catalog.scope);
}

export function createDistributionModel(block: NativeDistribution, catalog: DistributionCatalog) {
  const isHASelection = (id: unknown) => entryAt(block.selections, id)?.record === catalog.scope;
  const isHARule = (id: string) => isHASelection(entryAt(block.rules, id)?.selection);
  const affected = (kind: "selections" | "outputs", id: string) => {
    const reference = kind === "selections" ? "selection" : "output";
    return Object.keys(block.rules).filter(
      (rule) => entryAt(block.rules, rule)?.[reference] === id,
    );
  };
  const outputSupportsHA = (id: string) =>
    usableContracts(catalog, entryAt(block.outputs, id)?.type).length > 0;
  function editable(kind: Collection, id: string) {
    if (kind === "selections") return isHASelection(id);
    if (kind === "rules") return isHARule(id) || entryAt(block.rules, id)?.selection === "";
    return (
      (outputSupportsHA(id) || entryAt(block.outputs, id)?.type === "") &&
      affected("outputs", id).every(isHARule)
    );
  }
  function entries(kind: Collection) {
    return Object.keys(block[kind]).filter((id) =>
      kind === "outputs" ? outputSupportsHA(id) || editable(kind, id) : editable(kind, id),
    );
  }
  function set(kind: Collection, id: string, value: Entry) {
    if (Object.hasOwn(block[kind], id) && !editable(kind, id)) throw new Error(text.notEditable);
    if (kind === "selections" && value.record !== catalog.scope)
      throw new Error(text.onlySelections);
    if (kind === "rules" && value.selection !== "" && !isHASelection(value.selection))
      throw new Error(text.selectSelection);
    if (kind === "outputs" && !usableContracts(catalog, value.type).length)
      throw new Error(text.unsupportedOutput);
    return { ...block, [kind]: { ...block[kind], [id]: value } };
  }
  function add(kind: Collection, id: string) {
    if (!id || Object.hasOwn(block[kind], id)) throw new Error(text.idTaken);
    const initial = {
      selections: { record: catalog.scope, include: { match: "all" } },
      outputs: { type: "" },
      rules: { enabled: false, selection: "", output: "", settings: {} },
    }[kind];
    return { ...block, [kind]: { ...block[kind], [id]: initial } };
  }
  function remove(kind: Collection, id: string) {
    if (!editable(kind, id) || (kind !== "rules" && affected(kind, id).length))
      throw new Error(text.stillUsed);
    const { [id]: _, ...remaining } = block[kind];
    return { ...block, [kind]: remaining };
  }
  return { entries, editable, affected, add, set, remove, isHASelection };
}

export type DistributionModel = ReturnType<typeof createDistributionModel>;
