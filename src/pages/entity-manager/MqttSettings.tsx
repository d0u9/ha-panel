import { historyRanges } from "../../core/history";
import type { PublicationStatus } from "../../data/collections/mqtt-status";
import { changeMqttRule, type MqttExportRule, validTopic } from "../../data/mqtt-export";
import text from "./en.json";
import type { EntityRow } from "./model";

export function MqttSettings({
  row,
  rule,
  publication,
  onChange,
}: {
  row: EntityRow;
  rule?: MqttExportRule;
  publication?: PublicationStatus;
  onChange: (change: Partial<MqttExportRule>) => void;
}) {
  const current = changeMqttRule(rule, {});
  const choices = Array.from(
    new Set([...Object.keys(row.details ?? {}), ...current.attributeNames]),
  ).sort();
  return (
    <div className="grid gap-2 min-w-48">
      <label className="flex gap-1 items-center">
        <input
          type="checkbox"
          checked={rule?.enabled ?? false}
          aria-label={`${row.id} ${text.mqttExport}`}
          onChange={(event) => onChange({ enabled: event.target.checked })}
        />
        {rule?.enabled ? text.mqttOn : text.mqttOff}
      </label>
      <MqttPublicationStatus current={current} publication={publication} />
      <details>
        <summary className="cursor-pointer">{text.mqttSettings}</summary>
        <label className="block">
          {text.mqttTopic}
          <input
            className="panel-control w-full"
            value={current.topic}
            onChange={(event) => onChange({ topic: event.target.value })}
          />
        </label>
        <label className="block">
          {text.mqttTrigger}
          <select
            className="panel-control w-full"
            value={current.trigger.kind}
            onChange={(event) =>
              onChange({
                trigger:
                  event.target.value === "interval"
                    ? { kind: "interval", seconds: 60 }
                    : { kind: "change" },
              })
            }
          >
            <option value="change">{text.mqttChange}</option>
            <option value="interval">{text.mqttInterval}</option>
          </select>
        </label>
        {current.trigger.kind === "interval" && (
          <label>
            {text.mqttSeconds}{" "}
            <input
              className="panel-control w-full"
              type="number"
              min="1"
              step="1"
              value={current.trigger.seconds}
              onChange={(event) =>
                onChange({ trigger: { kind: "interval", seconds: event.target.valueAsNumber } })
              }
            />
          </label>
        )}
        <label className="block">
          {text.mqttQos}
          <select
            className="panel-control"
            value={current.qos}
            onChange={(event) => onChange({ qos: +event.target.value as MqttExportRule["qos"] })}
          >
            {[0, 1, 2].map((qos) => (
              <option key={qos} value={qos}>
                {qos}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <input
            type="checkbox"
            checked={current.retain}
            onChange={(event) => onChange({ retain: event.target.checked })}
          />{" "}
          {text.mqttRetain}
        </label>
        <fieldset>
          <legend>{text.mqttAttributes}</legend>
          {choices.map((attribute) => (
            <label className="block" key={attribute}>
              <input
                type="checkbox"
                checked={current.attributeNames.includes(attribute)}
                onChange={(event) =>
                  onChange({
                    attributeNames: event.target.checked
                      ? [...current.attributeNames, attribute]
                      : current.attributeNames.filter((value) => value !== attribute),
                  })
                }
              />{" "}
              {attribute}
            </label>
          ))}
        </fieldset>
        <MqttHistorySettings current={current} onChange={onChange} />
      </details>
    </div>
  );
}

function MqttPublicationStatus({
  current,
  publication,
}: {
  current: MqttExportRule;
  publication?: PublicationStatus;
}) {
  return (
    <>
      {current.enabled && !validTopic(current.topic) && (
        <p role="status" className="text-xs">
          {text.mqttTopicRequired}
        </p>
      )}
      {current.enabled && (
        <p className="text-xs text-muted">
          {publication?.lastPublished
            ? `${text.mqttPublished}: ${publication.lastPublished}`
            : text.mqttNotPublished}
        </p>
      )}
      {publication?.error && (
        <p role="alert" className="text-xs">
          {publication.error}
        </p>
      )}
    </>
  );
}

function MqttHistorySettings({
  current,
  onChange,
}: {
  current: MqttExportRule;
  onChange: (change: Partial<MqttExportRule>) => void;
}) {
  return (
    <fieldset>
      <legend>{text.mqttHistory}</legend>
      {Object.values(historyRanges).map(({ label, duration }) => {
        const seconds = duration / 1000;
        return (
          <label key={seconds} className="block">
            <input
              type="checkbox"
              checked={current.historySeconds.includes(seconds)}
              onChange={(event) =>
                onChange({
                  historySeconds: event.target.checked
                    ? [...current.historySeconds, seconds]
                    : current.historySeconds.filter((value) => value !== seconds),
                })
              }
            />{" "}
            {label}
          </label>
        );
      })}
    </fieldset>
  );
}
