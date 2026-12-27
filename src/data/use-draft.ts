import { useState } from "react";
import { usePanelFileAccess } from "../backend/panel-data";
import { messageOf } from "../core/error";
import type { DataSource, PageData } from "../core/subpage";

/** One section's document with an administrator's unsaved draft over it; a failed save keeps the draft. */
export function useDraft<T>(
  section: DataSource<T>,
  data: PageData<T>,
  reload: () => Promise<unknown>,
  saveFailed: string,
) {
  const [file] = section.dataFiles;
  const access = usePanelFileAccess();
  const [draft, setDraft] = useState<{ value: T; version?: string }>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const stored = data.status === "ready" ? data : undefined;
  const value = draft?.value ?? stored?.value;
  const version = draft?.version ?? stored?.versions?.[file];
  async function save() {
    if (!draft?.version || !stored || saving) return;
    setSaving(true);
    setError("");
    try {
      section.validate({ [file]: draft.value });
      await access.save(stored.folder, file, JSON.stringify(draft.value), draft.version);
      await reload();
      setDraft(undefined);
    } catch (error) {
      setError(messageOf(error, saveFailed));
    } finally {
      setSaving(false);
    }
  }
  return {
    value,
    change(update: (value: T) => T) {
      if (value !== undefined) setDraft({ value: update(value), version });
    },
    save,
    error,
    saving,
    dirty: !!draft,
    editable: !!stored,
    canSave: !!version,
    discard: () => {
      setDraft(undefined);
      setError("");
    },
  };
}
