export interface ConfigEntry {
  id: string;
  domain: string;
  title: string;
  state: string;
  reason?: string;
  disabled: boolean;
}

export interface ConfigFlow {
  id: string;
  domain: string;
  source: string;
  /** The configured integration the flow is for, when it is not a new one. */
  entryId?: string;
  name?: string;
}

export interface RepairIssue {
  id: string;
  domain: string;
  /** The integration the issue is about, which may differ from the one reporting it. */
  subject: string;
  translationKey: string;
  placeholders: Readonly<Record<string, string>>;
  severity: string;
  ignored: boolean;
}

export interface HaNotification {
  id: string;
  message: string;
  createdAt: string;
}

/** HA's own backend texts, by their full key. */
export type Translations = Readonly<Record<string, string>>;
