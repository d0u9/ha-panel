import { useMemo } from "react";
import type { RegistryKind } from "../../core/registry";
import type { DeviceSettings } from "../../data/device-rules";
import {
  createEntityPolicy,
  type EntityRule,
  type EntitySettings,
  referenceKey,
} from "../../data/entity-policy";
import { type DeviceEditor, useDeviceEditor } from "../../data/use-device-editor";
import { type EntityPolicyEditor, useEntityPolicyEditor } from "../../data/use-entity-policy";
import { useRegistries } from "../../data/use-registries";
import { useAllEntities, useEntityFormatter } from "../../ha/home";
import { type DeviceRow, deviceRows } from "./devices";
import text from "./en.json";
import type { LabelOption } from "./LabelPicker";
import { type EntityRow, entityRows } from "./model";
import { toggled } from "./toggled";

const registries: readonly RegistryKind[] = ["entities", "devices", "areas", "floors", "labels"];

/** Why a device cannot be changed, by what is known of the ways to name devices. */
const refusals: Record<DeviceEditor["naming"], string> = {
  loading: text.loading,
  failed: text.devicesFailed,
  known: text.cannotLabel,
};

/** Rows a change is for. */
export interface Targets {
  devices: readonly DeviceRow[];
  entities: readonly EntityRow[];
}

/** The ways to change rows, each in the draft of the part that owns it. */
function changes(editor: EntityPolicyEditor, deviceEditor: DeviceEditor) {
  function setEntities(
    targets: readonly EntityRow[],
    settings: (row: EntityRow) => EntitySettings,
  ) {
    const byKey = new Map(targets.filter((row) => row.settable).map((row) => [row.key, row]));
    if (!byKey.size) return;
    editor.change(
      Array.from(byKey.values(), ({ ref }) => ref),
      (rule) => {
        const row = byKey.get(referenceKey(rule.ref));
        return row ? { ...rule, settings: { ...rule.settings, ...settings(row) } } : rule;
      },
    );
  }
  function setDevices(targets: readonly DeviceRow[], settings: (row: DeviceRow) => DeviceSettings) {
    const byId = new Map(targets.filter((row) => row.settable).map((row) => [row.id, row]));
    if (!byId.size) return;
    deviceEditor.change(Array.from(byId.keys()), (id) => {
      const row = byId.get(id);
      return row ? settings(row) : {};
    });
  }
  function changeRules(targets: readonly EntityRow[], update: (rule: EntityRule) => EntityRule) {
    editor.change(
      targets.map(({ ref }) => ref),
      update,
    );
  }
  return {
    setEntities,
    setDevices,
    changeRules,
    /** The three ways an entity is seen; what is on is Home Assistant's default and needs no value. */
    setEnabled: (targets: readonly EntityRow[], on: boolean) =>
      setEntities(targets, () => ({ disabled_by: on ? null : "user" })),
    setVisibleInHome: (targets: readonly EntityRow[], on: boolean) =>
      setEntities(targets, () => ({ hidden_by: on ? null : "user" })),
    setVisibleInPanel: (targets: readonly EntityRow[], on: boolean) =>
      changeRules(targets, (rule) => ({ ...rule, hidden: on ? undefined : true })),
    setLabel({ devices, entities }: Targets, label: string, on: boolean) {
      const labels = (row: EntityRow | DeviceRow) => ({
        labels: toggled(row.labelIds, label, on),
      });
      setEntities(entities, labels);
      setDevices(devices, labels);
    },
    setArea({ devices, entities }: Targets, area_id: string | null) {
      setEntities(entities, () => ({ area_id }));
      setDevices(devices, () => ({ area_id }));
    },
  };
}

/** The devices and entities of the home with the unsaved changes over them, and the ways to change them. */
export function useManager() {
  const { model: registry, loading, error } = useRegistries(registries);
  const entities = useAllEntities();
  const format = useEntityFormatter();
  const editor = useEntityPolicyEditor(text.error);
  const deviceEditor = useDeviceEditor(registry, text.error);
  const policy = useMemo(
    () => createEntityPolicy(editor.rules, registry),
    [editor.rules, registry],
  );
  const rows = useMemo(
    () => entityRows(entities, registry, format, (id) => policy.rule(id)?.settings),
    [entities, registry, format, policy],
  );
  const devices = deviceRows(registry, deviceEditor.rule, deviceEditor.known);
  const options: LabelOption[] = registry.labelOptions().map((label) => ({
    ...label,
    uses: [...rows, ...devices].filter(({ labelIds }) => labelIds.includes(label.id)).length,
  }));
  return {
    ...changes(editor, deviceEditor),
    ...{ registry, rows, devices, options, policy, editor },
    loading: loading || editor.source.loading,
    failed: error || editor.source.error || deviceEditor.failed,
    errors: [
      editor.error,
      deviceEditor.error,
      deviceEditor.naming === "failed" ? refusals.failed : "",
    ].filter(Boolean),
    /** Why a device that is not settable is not. */
    deviceRefusal: refusals[deviceEditor.naming],
    saving: editor.saving || deviceEditor.saving,
    dirty: editor.dirty || deviceEditor.dirty,
    canSave: editor.canSave && deviceEditor.canSave,
    /** Each part keeps its own draft when it cannot be saved. */
    async save() {
      await deviceEditor.save();
      await editor.save();
    },
    discard() {
      deviceEditor.discard();
      editor.discard();
    },
  };
}

export type Manager = ReturnType<typeof useManager>;
