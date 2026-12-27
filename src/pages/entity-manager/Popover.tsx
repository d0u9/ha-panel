import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

const gap = 4;

/** A button that opens a panel beside itself; a click elsewhere or Escape closes it. */
export function Popover({
  label,
  title,
  className,
  disabled,
  trigger,
  children,
}: {
  label: string;
  title?: string;
  className: string;
  disabled?: boolean;
  trigger: ReactNode;
  children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open || !button.current || !panel.current) return;
    const anchor = button.current.getBoundingClientRect();
    const { offsetWidth, offsetHeight, style } = panel.current;
    const below = anchor.bottom + gap;
    const lowest = Math.max(gap, window.innerHeight - offsetHeight - gap);
    style.left = `${Math.max(gap, Math.min(anchor.left, window.innerWidth - offsetWidth - gap))}px`;
    style.top = `${Math.min(below, lowest)}px`;
  }, [open]);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={title}
        onClick={() => panel.current?.togglePopover()}
      >
        {trigger}
      </button>
      <div
        ref={panel}
        popover="auto"
        role="dialog"
        aria-label={label}
        className="panel-popover"
        onToggle={(event) => setOpen(event.newState === "open")}
      >
        {open && children}
      </div>
    </>
  );
}
