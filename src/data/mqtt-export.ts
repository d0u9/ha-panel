/** Authored MQTT publication settings. Topics and references are chosen by the administrator. */
import { isRecord } from "./record";

export type PublicationTrigger = { kind: "change" } | { kind: "interval"; seconds: number };

export interface MqttExportRule {
  enabled: boolean;
  topic: string;
  attributeNames: string[];
  trigger: PublicationTrigger;
  qos: 0 | 1 | 2;
  retain: boolean;
  historySeconds: number[];
}

export function newMqttRule(topic: string): MqttExportRule {
  return {
    enabled: false,
    topic,
    attributeNames: [],
    trigger: { kind: "change" },
    qos: 1,
    retain: true,
    historySeconds: [],
  };
}

export function validTopic(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !/[+#\0]/.test(value) &&
    new TextEncoder().encode(value).length <= 65535
  );
}

function positiveSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function validTrigger(value: unknown): value is PublicationTrigger {
  return (
    isRecord(value) &&
    ((value.kind === "change" && Object.keys(value).length === 1) ||
      (value.kind === "interval" &&
        Object.keys(value).length === 2 &&
        positiveSeconds(value.seconds)))
  );
}

export function validMqttRule(value: unknown): value is MqttExportRule {
  return (
    isRecord(value) &&
    Object.keys(value).length === 7 &&
    typeof value.enabled === "boolean" &&
    (validTopic(value.topic) || (!value.enabled && value.topic === "")) &&
    Array.isArray(value.attributeNames) &&
    value.attributeNames.every(
      (attribute) => typeof attribute === "string" && attribute.length > 0,
    ) &&
    new Set(value.attributeNames).size === value.attributeNames.length &&
    validTrigger(value.trigger) &&
    (value.qos === 0 || value.qos === 1 || value.qos === 2) &&
    typeof value.retain === "boolean" &&
    Array.isArray(value.historySeconds) &&
    value.historySeconds.every(positiveSeconds) &&
    new Set(value.historySeconds).size === value.historySeconds.length
  );
}

export function changeMqttRule(
  current: MqttExportRule | undefined,
  change: Partial<MqttExportRule>,
  topic = "",
): MqttExportRule {
  return { ...(current ?? newMqttRule(topic)), ...change };
}
