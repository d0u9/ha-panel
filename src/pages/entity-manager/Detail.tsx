import { ExternalLink, Tag, X } from "lucide-react";
import type { ReactNode } from "react";
import type { LabelRegistryEntry } from "../../core/registry";
import type { EntitySettings } from "../../data/entity-policy";
import { devicePath, entityPath } from "../../ha/devices";
import { LabelChip } from "../../theme/LabelChip";
import { type DeviceRow, pendingDevice } from "./devices";
import text from "./en.json";
import { ItemLabels } from "./ItemLabels";
import { type EntityRow, pendingSettings } from "./model";
import { settingNames, shown } from "./settings";
import type { Manager, Targets } from "./use-manager";

function TextSetting({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="text-control">
      {label}
      <input
        className="panel-control w-full"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function AreaSetting({
  manager,
  value,
  onChange,
}: {
  manager: Manager;
  value: string;
  onChange: (area: string | null) => void;
}) {
  return (
    <label className="text-control">
      {text.area}
      <select
        className="panel-control w-full"
        value={value}
        onChange={(event) => onChange(event.target.value || null)}
      >
        <option value="">{text.default}</option>
        {manager.registry.areaOptions().map((area) => (
          <option key={area.id} value={area.id}>
            {area.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Labels({
  title,
  labels,
  children,
}: {
  title: string;
  labels: readonly LabelRegistryEntry[];
  children?: ReactNode;
}) {
  return (
    <section className="grid gap-1.5">
      <h3 className="text-control font-medium text-muted">{title}</h3>
      <div className="flex flex-wrap items-center gap-1">
        {labels.map(({ id, name, color }) => (
          <LabelChip key={id} name={name} color={color} />
        ))}
        {children}
      </div>
    </section>
  );
}

function OwnLabels({ targets, manager }: { targets: Targets; manager: Manager }) {
  const [item] = [...targets.devices, ...targets.entities];
  return (
    <Labels title={text.ownLabels} labels={item.ownLabels}>
      <ItemLabels {...{ targets, manager }} className="panel-control">
        <Tag size={15} aria-hidden="true" /> {text.editLabels}
      </ItemLabels>
    </Labels>
  );
}

function Differences({ settings }: { settings: readonly (keyof EntitySettings)[] }) {
  if (!settings.length) return null;
  return (
    <p className="text-xs text-muted">
      {text.pending}: {settings.map((name) => settingNames[name]).join(", ")}
    </p>
  );
}

function DeviceDetail({ row, manager }: { row: DeviceRow; manager: Manager }) {
  const { device, rule, settable } = row;
  const set = manager.setDevices;
  return (
    <>
      {row.description && <p className="text-control text-muted">{row.description}</p>}
      {settable ? (
        <>
          <TextSetting
            label={text.deviceName}
            value={shown(rule?.name, device.name)}
            onChange={(name) => set([row], () => ({ name: name || null }))}
          />
          <AreaSetting
            manager={manager}
            value={shown(rule?.area_id, device.areaId)}
            onChange={(area_id) => set([row], () => ({ area_id }))}
          />
        </>
      ) : (
        <p className="text-control text-muted">{manager.deviceRefusal}</p>
      )}
      <OwnLabels targets={{ devices: [row], entities: [] }} manager={manager} />
      <Differences settings={pendingDevice(device, rule)} />
    </>
  );
}

function EntityDetail({ row, manager }: { row: EntityRow; manager: Manager }) {
  const { id, entry } = row;
  const settings = manager.policy.rule(id)?.settings;
  const set = (change: EntitySettings) => manager.setEntities([row], () => change);
  const device = manager.devices.find((one) => one.id === row.deviceId);
  return (
    <>
      <p className="font-mono text-caption wrap-anywhere text-muted">{id}</p>
      {entry && row.settable && (
        <>
          <TextSetting
            label={text.name}
            value={shown(settings?.name, entry.name)}
            onChange={(name) => set({ name: name || null })}
          />
          <TextSetting
            label={text.id}
            value={shown(settings?.new_entity_id, id)}
            onChange={(new_entity_id) => set({ new_entity_id })}
          />
          <TextSetting
            label={text.icon}
            value={shown(settings?.icon, entry.icon)}
            onChange={(icon) => set({ icon: icon || null })}
          />
          <AreaSetting
            manager={manager}
            value={shown(settings?.area_id, entry.areaId)}
            onChange={(area_id) => set({ area_id })}
          />
        </>
      )}
      <OwnLabels targets={{ devices: [], entities: [row] }} manager={manager} />
      {device && device.tags.length > 0 && (
        <Labels title={text.deviceLabels} labels={device.ownLabels} />
      )}
      <Differences settings={pendingSettings(row, settings)} />
      {settings && (
        <button
          type="button"
          className="panel-control"
          onClick={() => manager.changeRules([row], (rule) => ({ ...rule, settings: undefined }))}
        >
          {text.clearSettings}
        </button>
      )}
      {row.details && (
        <section>
          <h3 className="text-control font-medium text-muted">{text.details}</h3>
          <pre className="overflow-auto text-caption whitespace-pre-wrap">
            {JSON.stringify(row.details, null, 2)}
          </pre>
        </section>
      )}
    </>
  );
}

/** Home Assistant's own pages for it, in another tab while a draft here would be lost. */
function HomeLinks({
  deviceId,
  entityId,
  apart,
}: {
  deviceId?: string;
  entityId?: string;
  apart: boolean;
}) {
  const links = [
    ...(entityId ? [{ name: text.entityInHome, href: entityPath(entityId) }] : []),
    ...(deviceId ? [{ name: text.deviceInHome, href: devicePath(deviceId) }] : []),
  ];
  return (
    <nav aria-label={text.inHome} className="flex flex-wrap gap-2">
      {links.map(({ name, href }) => (
        <a
          key={href}
          className="panel-control"
          href={href}
          target={apart ? "_blank" : undefined}
          rel="noreferrer"
        >
          <ExternalLink size={15} aria-hidden="true" /> {name}
        </a>
      ))}
    </nav>
  );
}

/** One device or entity beside the table, which stays in use. */
export function Detail({
  opened,
  manager,
  close,
}: {
  opened: string;
  manager: Manager;
  close: () => void;
}) {
  const device = manager.devices.find(({ key }) => key === opened);
  const entity = manager.rows.find(({ key }) => key === opened);
  const name = device?.name ?? entity?.name;
  if (name === undefined) return null;
  return (
    <aside className="entity-detail" aria-label={name}>
      <header className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 text-base font-semibold wrap-anywhere">{name}</h2>
        <button
          type="button"
          className="panel-control size-9 shrink-0 p-0"
          aria-label={text.close}
          onClick={close}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <HomeLinks
        deviceId={device?.id ?? entity?.deviceId}
        entityId={entity?.id}
        apart={manager.dirty}
      />
      {device && <DeviceDetail row={device} manager={manager} />}
      {entity && <EntityDetail row={entity} manager={manager} />}
    </aside>
  );
}
