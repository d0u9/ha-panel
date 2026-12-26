import { useState } from "react";
import { usePanelFileAccess } from "../../backend/panel-data";
import { messageOf } from "../../core/error";
import { useUser } from "../../ha/session";
import { FileButton } from "../../theme/FileButton";
import labels from "./editor/en.json";
import { createLayout } from "./transfer";

/** The empty canvas shown before any layout exists; an administrator starts one by uploading a floor plan. */
export function EmptyPlan({ folder, reload }: { folder: URL; reload?: () => Promise<unknown> }) {
  const admin = useUser()?.admin === true;
  const access = usePanelFileAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function upload(image: File) {
    setBusy(true);
    setError(undefined);
    try {
      await createLayout((files) => access.saveSection(folder, files), image);
      await reload?.();
    } catch (reason) {
      setError(messageOf(reason, labels.uploadFailed));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="floor-plan-canvas flex flex-1 flex-col items-center justify-center gap-3 p-5 text-center">
      <h1 className="text-xl font-semibold">{labels.emptyTitle}</h1>
      <p className="text-sm text-muted">{admin ? labels.emptyAdmin : labels.emptyViewer}</p>
      {admin && (
        <FileButton
          primary
          label={busy ? labels.uploading : labels.upload}
          accept="image/*"
          disabled={busy}
          onFile={(image) => void upload(image)}
        />
      )}
      {error && (
        <p className="text-sm" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
