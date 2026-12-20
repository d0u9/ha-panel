import { useMemo } from "react";
import type { Subpage } from "../../core/subpage";
import { useEntities } from "../../data/hass-hooks";
import type { DeviceRegistryEntry, RegistryKind } from "../../data/registry-model";
import { useEntityPolicy } from "../../data/use-entity-policy";
import { useRegistries } from "../../data/use-registries";
import labels from "./en.json";
import { appDeviceReadings } from "./model";

const requiredRegistries: readonly RegistryKind[] = ["devices", "entities"];
// The registration namespace documented by HA's Mobile App integration.
const appIntegration = "mobile_app";

function DeviceCard({
  device,
  entityIds,
}: {
  device: DeviceRegistryEntry;
  entityIds: readonly string[];
}) {
  const states = useEntities(entityIds);
  const { otherReadings, batteries, updatedAt } = useMemo(
    () => appDeviceReadings(entityIds, states),
    [entityIds, states],
  );
  const description = [
    device.manufacturer,
    device.model,
    device.softwareVersion && `${labels.operatingSystem} ${device.softwareVersion}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const update = updatedAt === undefined ? undefined : new Date(updatedAt);
  return (
    <article className="panel-card min-w-0">
      <header className="mb-3">
        <h2 className="wrap-anywhere text-base font-semibold">{device.name}</h2>
        {description && <p className="mt-1 wrap-anywhere text-xs text-muted">{description}</p>}
      </header>
      <dl className="grid gap-2 border-t border-divider py-3">
        {batteries.map((reading) => (
          <div key={reading.id} className="flex items-baseline justify-between gap-3">
            <dt className="wrap-anywhere text-control text-muted">{reading.name}</dt>
            <dd className="text-sm font-semibold tabular-nums">{reading.value}</dd>
          </div>
        ))}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <dt className="text-control text-muted">{labels.latestUpdate}</dt>
          <dd className="text-control tabular-nums">
            {update ? (
              <time dateTime={update.toISOString()}>
                {new Intl.DateTimeFormat(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(update)}
              </time>
            ) : (
              labels.noUpdate
            )}
          </dd>
        </div>
      </dl>
      {otherReadings.length ? (
        <details className="border-t border-divider pt-2">
          <summary className="cursor-pointer py-1 text-control font-medium text-accent">
            {labels.readings} ({otherReadings.length})
          </summary>
          <dl className="mt-2">
            {otherReadings.map(({ id, name, value }) => (
              <div
                key={id}
                className="flex items-baseline justify-between gap-3 border-t border-divider py-2"
              >
                <dt className="min-w-0 wrap-anywhere text-control">{name}</dt>
                <dd className="min-w-0 wrap-anywhere text-end text-control font-medium tabular-nums">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      ) : !batteries.length ? (
        <p className="border-t border-divider pt-2 text-control text-muted">{labels.noReadings}</p>
      ) : null}
    </article>
  );
}

function AppDevices() {
  const registry = useRegistries(requiredRegistries);
  const { policy, loading, error } = useEntityPolicy();
  const devices = useMemo(
    () =>
      registry.model
        .devicesForIntegration(appIntegration)
        .map(({ device, entityIds }) => ({ device, entityIds: entityIds.filter(policy.visible) })),
    [registry.model, policy],
  );
  return (
    <section className="min-h-0 flex-1 overflow-auto">
      <h1 className="mb-4 text-2xl font-semibold">{labels.title}</h1>
      {(registry.loading || loading) && (
        <p role="status" className="mb-3 text-sm text-muted">
          {labels.loading}
        </p>
      )}
      {(registry.error || error) && (
        <p role="status" className="mb-3 text-sm text-muted">
          {labels.error}
        </p>
      )}
      {!registry.loading && !loading && !registry.error && !error && !devices.length && (
        <p className="panel-card text-sm text-muted">{labels.empty}</p>
      )}
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {devices.map(({ device, entityIds }) => (
          <DeviceCard key={device.id} device={device} entityIds={entityIds} />
        ))}
      </div>
    </section>
  );
}

export const appDevices: Subpage<never> = {
  id: "app-devices",
  title: labels.title,
  Component: AppDevices,
};
