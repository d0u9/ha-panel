import labels from "./en.json";

/** Says that the grouping information still loads or is incomplete; what is incomplete hides no reading. */
export function RegistryNotice({ loading, error }: { loading: boolean; error: boolean }) {
  return (
    <>
      {loading && (
        <p role="status" className="text-sm text-muted">
          {labels.loading}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {labels.error}
        </p>
      )}
    </>
  );
}
