import type { Subpage } from "../../core/subpage";
import { panelVersion } from "../../core/version";

function Settings() {
  return (
    <section>
      <h1 className="mb-4 text-[28px] leading-tight font-semibold tracking-[-0.035em] sm:text-[34px]">
        Settings
      </h1>
      <dl className="panel-card max-w-lg">
        <div className="flex items-baseline justify-between gap-4 px-1 py-1.5">
          <dt className="text-sm font-medium">Version</dt>
          <dd className="text-sm font-medium text-muted tabular-nums">{panelVersion}</dd>
        </div>
      </dl>
    </section>
  );
}

export const settings: Subpage<never> = {
  id: "settings",
  title: "Settings",
  adminOnly: true,
  standalone: true,
  Component: Settings,
};
