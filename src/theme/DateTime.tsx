const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A date and time in the viewer's format; `value` in milliseconds. */
export function DateTime({ value }: { value: number }) {
  return <time dateTime={new Date(value).toISOString()}>{format.format(value)}</time>;
}
