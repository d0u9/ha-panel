import {
  activePublicationRules,
  type PublicationRuleStatus,
  type PublicationStatus,
} from "../../backend/distribution";
import type { useDistribution } from "../../backend/use-distribution";
import { DateTime } from "../../theme/DateTime";
import { Facts } from "../../theme/Facts";
import text from "./en.json";

function time(value: number | null) {
  return value === null ? undefined : <DateTime value={value} />;
}

function Rule({ rule }: { rule: PublicationRuleStatus }) {
  return (
    <li className="grid gap-1 border-t border-divider pt-3">
      <h3 className="text-control font-medium">{rule.rule}</h3>
      <Facts
        facts={{
          [text.status]: rule.status,
          [text.publishedRevision]: rule.publishedRevision ?? text.unavailable,
          [text.publishedAt]: time(rule.publishedAt),
          [text.matched]: rule.count,
          [text.unresolved]: rule.count === undefined ? undefined : (rule.unresolved ?? 0),
        }}
      />
      {rule.error && (
        <p role="alert" className="text-control">
          {rule.error}
        </p>
      )}
    </li>
  );
}

function Status({ value }: { value: PublicationStatus }) {
  const rules = activePublicationRules(value);
  return (
    <>
      <Facts
        facts={{
          [text.status]: value.status,
          [text.activeRevision]: value.activeRevision ?? text.unavailable,
          [text.attemptedRevision]: value.configuration ?? text.unavailable,
          [text.observedAt]: time(value.observedAt),
        }}
      />
      {value.errors.map((error, index) => (
        <p key={`${error}-${index}`} role="alert" className="text-control">
          {error}
        </p>
      ))}
      {rules.length > 0 && (
        <ul className="grid gap-3">
          {rules.map((rule) => (
            <Rule key={rule.rule} rule={rule} />
          ))}
        </ul>
      )}
    </>
  );
}

export function Publication({
  publication,
}: {
  publication: ReturnType<typeof useDistribution>["publication"];
}) {
  return (
    <section className="panel-card grid gap-3">
      <h2 className="text-base font-semibold">{text.publication}</h2>
      {publication.status === "loading" && (
        <p role="status" className="text-muted">
          {text.loadingPublication}
        </p>
      )}
      {publication.status === "error" && <p role="alert">{publication.message}</p>}
      {publication.status === "ready" && <Status value={publication.publication} />}
    </section>
  );
}
