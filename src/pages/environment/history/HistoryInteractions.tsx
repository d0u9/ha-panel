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
import { PortalContainer } from "../../../core/portal";
import { useEntityPolicy } from "../../../data/use-entity-policy";
import type { HistoryTarget } from "./HistoryContent";
import { HistoryDialog } from "./HistoryDialog";
import { HistoryPreview } from "./HistoryPreview";

const previewDelay = 150;

type Trigger = (target: HistoryTarget) => ButtonHTMLAttributes<HTMLButtonElement>;
const HistoryTrigger = createContext<Trigger>(() => ({}));

export function useHistoryTrigger() {
  return useContext(HistoryTrigger);
}

export function HistoryInteractions({ children }: { children: ReactNode }) {
  const portal = useContext(PortalContainer);
  const { policy } = useEntityPolicy();
  const id = useId();
  const [preview, setPreview] = useState<{ target: HistoryTarget; anchor: HTMLElement }>();
  const [dialog, setDialog] = useState<HistoryTarget>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (preview && !preview.target.ids.every(policy.visible)) setPreview(undefined);
    if (dialog && !dialog.ids.every(policy.visible)) setDialog(undefined);
  }, [preview, dialog, policy]);

  function openPreview(anchor: HTMLElement, target: HistoryTarget) {
    if (dialog) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPreview({ anchor, target }), previewDelay);
  }

  function closePreview() {
    clearTimeout(timer.current);
    setPreview(undefined);
  }

  function trigger(target: HistoryTarget): ButtonHTMLAttributes<HTMLButtonElement> {
    return {
      "aria-haspopup": "dialog",
      "aria-describedby": preview?.target.ids[0] === target.ids[0] ? id : undefined,
      onPointerEnter: (event) => {
        if (event.pointerType !== "touch") openPreview(event.currentTarget, target);
      },
      onPointerLeave: closePreview,
      onFocus: (event) => openPreview(event.currentTarget, target),
      onBlur: closePreview,
      onClick: () => {
        closePreview();
        setDialog(target);
      },
    };
  }

  return (
    <HistoryTrigger.Provider value={trigger}>
      {children}
      {portal &&
        preview?.target.ids.every(policy.visible) &&
        createPortal(<HistoryPreview id={id} {...preview} />, portal)}
      {portal &&
        dialog?.ids.every(policy.visible) &&
        createPortal(
          <HistoryDialog target={dialog} onClose={() => setDialog(undefined)} />,
          portal,
        )}
    </HistoryTrigger.Provider>
  );
}
