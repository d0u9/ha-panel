import { Upload } from "lucide-react";
import { useRef } from "react";

/** The one control that takes a file: an ordinary button that opens the browser's file dialog. */
export function FileButton({
  label,
  accept,
  disabled,
  primary,
  onFile,
}: {
  label: string;
  accept: string;
  disabled?: boolean;
  primary?: boolean;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="panel-control"
        data-primary={primary}
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Upload size={15} aria-hidden="true" /> {label}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // The same file can be chosen again after it changed.
          event.currentTarget.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}
