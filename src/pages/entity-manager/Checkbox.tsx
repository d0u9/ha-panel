import { type ComponentProps, useEffect, useRef } from "react";

export type Checked = boolean | "mixed";

/** A checkbox that can also stand for several things of which only some are on. */
export function Checkbox({
  checked,
  onCheck,
  ...input
}: Omit<ComponentProps<"input">, "checked" | "onChange" | "ref" | "type"> & {
  checked: Checked;
  onCheck: (on: boolean) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = checked === "mixed";
  }, [checked]);
  return (
    <input
      {...input}
      ref={box}
      type="checkbox"
      checked={checked === true}
      onChange={(event) => onCheck(event.target.checked)}
    />
  );
}
