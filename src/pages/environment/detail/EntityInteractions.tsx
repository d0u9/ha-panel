import {
  type ButtonHTMLAttributes,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { isEntityId } from "../../../core/entity";
import { defaultHistoryRange, type HistoryRange, isHistoryRange } from "../../../core/history";
import { PortalContainer } from "../../../core/portal";
import { isRecord, isText } from "../../../core/record";
import { useViewState } from "../../../core/view-state";
import { useEntityPolicy } from "../../../data/use-entity-policy";
import type { HistoryTarget } from "../history/HistoryContent";
import { HistoryPreview } from "../history/HistoryPreview";
import { EntityDialog } from "./EntityDialog";

const previewDelay = 150;

interface OpenDialog extends HistoryTarget {
  range: HistoryRange;
}

export function isOpenDialog(value: unknown): value is OpenDialog {
  return (
    isRecord(value) &&
    isText(value.name) &&
    Array.isArray(value.ids) &&
    value.ids.every(isEntityId) &&
    isHistoryRange(value.range)
  );
}

type Trigger = (target: HistoryTarget) => ButtonHTMLAttributes<HTMLButtonElement>;
const EntityTrigger = createContext<Trigger>(() => ({}));

export function useEntityTrigger() {
  return useContext(EntityTrigger);
}

/** The open dialog, which going back opens again and which closes once an entity is hidden. */
function useOpenDialog(visible: (id: string) => boolean, ready: boolean) {
  const [dialog, setDialog] = useViewState<OpenDialog | undefined>(
    "environment/dialog",
    undefined,
    isOpenDialog,
  );
  useEffect(() => {
    // Until the policy is there nothing is visible, which says nothing about the dialog.
    if (ready && dialog && !dialog.ids.every(visible)) setDialog(undefined);
  }, [dialog, setDialog, visible, ready]);
  return [dialog, setDialog] as const;
}

/** The preview beside what the pointer or the focus rests on. */
function usePreview(visible: (id: string) => boolean) {
  const [preview, setPreview] = useState<{ target: HistoryTarget; anchor: HTMLElement }>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (preview && !preview.target.ids.every(visible)) setPreview(undefined);
  }, [preview, visible]);

  function openPreview(anchor: HTMLElement, target: HistoryTarget) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPreview({ anchor, target }), previewDelay);
  }

  function closePreview() {
    clearTimeout(timer.current);
    setPreview(undefined);
  }

  return { preview, openPreview, closePreview };
}

export function EntityInteractions({ children }: { children: ReactNode }) {
  const portal = useContext(PortalContainer);
  const { policy, ready } = useEntityPolicy();
  const id = useId();
  const [dialog, setDialog] = useOpenDialog(policy.visible, ready);
  const { preview, openPreview, closePreview } = usePreview(policy.visible);

  function trigger(target: HistoryTarget): ButtonHTMLAttributes<HTMLButtonElement> {
    return {
      "aria-haspopup": "dialog",
      "aria-describedby": preview?.target.ids[0] === target.ids[0] ? id : undefined,
      onPointerEnter: (event) => {
        if (!dialog && event.pointerType !== "touch") openPreview(event.currentTarget, target);
      },
      onPointerLeave: closePreview,
      onFocus: (event) => {
        if (!dialog) openPreview(event.currentTarget, target);
      },
      onBlur: closePreview,
      onClick: () => {
        closePreview();
        setDialog({ ...target, range: defaultHistoryRange });
      },
    };
  }

  return (
    <EntityTrigger.Provider value={trigger}>
      {children}
      {portal &&
        preview?.target.ids.every(policy.visible) &&
        createPortal(<HistoryPreview id={id} {...preview} />, portal)}
      {portal &&
        dialog?.ids.every(policy.visible) &&
        createPortal(
          <EntityDialog
            target={dialog}
            range={dialog.range}
            onRange={(range) => setDialog({ ...dialog, range })}
            onClose={() => setDialog(undefined)}
          />,
          portal,
        )}
    </EntityTrigger.Provider>
  );
}
