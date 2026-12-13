import { css, html, LitElement, type PropertyValues } from "lit";
import { html as staticHtml, unsafeStatic } from "lit/static-html.js";
import { loadPageData } from "../data/load";
import { subpages } from "./registry";
import type { PageData, Subpage } from "./subpage";

export class MyHomeShell extends LitElement {
  static properties = {
    hass: { attribute: false },
    panel: { attribute: false },
    route: { attribute: false },
    narrow: { attribute: false },
    data: { state: true },
  };

  declare hass?: unknown;
  declare panel?: { config?: Record<string, { data?: string }> };
  declare route?: { prefix: string; path: string };
  declare narrow?: boolean;
  private data: PageData<unknown> = { status: "loading" };
  private pending?: Promise<PageData<unknown>>;

  static styles = css`
    :host {
      display: block;
      min-height: 100%;
      background: var(--primary-background-color);
      color: var(--primary-text-color);
      font-family: var(--ha-font-family-body);
      padding: var(--ha-space-4);
      box-sizing: border-box;
    }
  `;

  protected willUpdate(changed: PropertyValues<this>) {
    const selected = subpages[0];
    if (!changed.has("panel") || !selected) return;

    this.data = { status: "loading" };
    const pending = loadPageData(selected, this.panel?.config?.[selected.id]?.data, fetch);
    this.pending = pending;
    void pending.then((data) => {
      if (this.pending === pending) this.data = data;
    });
  }

  private renderPage(page: Subpage<unknown>) {
    const tag = unsafeStatic(page.element);
    return staticHtml`<${tag} .hass=${this.hass} .data=${this.data}></${tag}>`;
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
