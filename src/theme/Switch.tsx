import { type ReactNode, useState } from "react";
import { messageOf } from "../core/error";
import labels from "./en.json";

/**
 * Switches something of the home that is on or off. `name` says what it is; `children`, if any, stand before it.
 * It shows the state the home reports, so it moves once the home reports the change; without a
 * state there is nothing to switch.
 */
export function Switch({
  name,
  on,
  onSwitch,
  children,
}: {
  name: string;
  on?: boolean;
  onSwitch: (on: boolean) => Promise<void>;
  children?: ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function change(next: boolean) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      await onSwitch(next);
    } catch (reason) {
      setError(messageOf(reason, labels.switchFailed));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <label className="flex items-center justify-between gap-4">
        {children}
        <input
          type="checkbox"
          role="switch"
          className="panel-switch"
          aria-label={name}
          checked={on === true}
          aria-checked={on === true}
          disabled={on === undefined}
          aria-busy={pending}
          onChange={(event) => void change(event.currentTarget.checked)}
        />
      </label>
      {error && (
        <p role="alert" className="mt-1 min-w-40 text-sm font-normal">
          {error}
        </p>
      )}
    </>
  );
}
