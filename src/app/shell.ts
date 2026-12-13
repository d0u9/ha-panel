import { css, html, LitElement, type PropertyValues } from "lit";
import { html as staticHtml, unsafeStatic } from "lit/static-html.js";
import type { PageData, Subpage } from "../core/subpage";
import { loadPageData } from "../data/load";
import { subpages } from "./registry";

type PanelConfig = Record<string, { data?: string } | undefined>;

export class MyHomeShell extends LitElement {
  static properties = {
    panel: { attribute: false },
    route: { attribute: false },
    narrow: { attribute: false },
    data: { state: true },
  };

  declare panel?: { config?: PanelConfig };
  declare route?: { prefix: string; path: string };
  declare narrow?: boolean;
  private data: PageData<unknown> = { status: "loading" };
  private folder?: string;
  private pending?: Promise<PageData<unknown>>;
  private currentHass?: unknown;

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100dvh;
      background: var(--primary-background-color);
      color: var(--primary-text-color);
      font-family: var(--ha-font-family-body);
      padding: var(--ha-space-4);
      box-sizing: border-box;
    }
    [data-page] { flex: 1; min-height: 0; }
  `;

  // Home Assistant sets hass on every state change. The shell does not render
  // it; it hands the new value to the page, which decides whether to update.
  set hass(hass: unknown) {
    this.currentHass = hass;
    const page = this.renderRoot?.querySelector<HTMLElement & { hass?: unknown }>("[data-page]");
    if (page) page.hass = hass;
  }

  get hass(): unknown {
    return this.currentHass;
  }

  protected willUpdate(changed: PropertyValues<this>) {
    const selected = subpages[0];
    if (!changed.has("panel") || !selected) return;
    const folder = this.panel?.config?.[selected.id]?.data;
    if (folder === this.folder && this.pending) return;

    this.folder = folder;
    this.data = { status: "loading" };
    const pending = loadPageData(selected, folder, fetch);
    this.pending = pending;
    void pending.then((data) => {
      if (this.pending === pending) this.data = data;
    });
  }

  private renderPage(page: Subpage<unknown>) {
    const tag = unsafeStatic(page.element);
    return staticHtml`<${tag} data-page .hass=${this.currentHass} .data=${this.data} .narrow=${this.narrow}></${tag}>`;
  }

  render() {
    const selected = subpages[0];
    return html`
      <nav aria-label="My Home">
        ${subpages.map((page) => html`<span>${page.title}</span>`)}
      </nav>
      ${selected && this.renderPage(selected)}
    `;
  }
}
