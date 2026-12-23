import labels from "./en.json";

/** Says that the grouping information still loads or is incomplete; the readings show either way. */
export function RegistryNotice({ loading, error }: { loading: boolean; error: boolean }) {
  return (
    <>
      {loading && (
        <p role="status" className="text-sm text-muted">
          {labels.loading}
        </p>
      )}
      {error && (
        <p role="status" className="text-sm text-muted">
          {labels.error}
        </p>
      )}
    </>
  );
}
