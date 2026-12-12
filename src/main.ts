import { css, html, LitElement } from "lit";

// The parts of the hass object this placeholder reads.
interface Hass {
  user: { name: string };
  states: Record<string, unknown>;
}

// Entry element for the Home Assistant panel_custom registration.
class MyHomePanel extends LitElement {
  static properties = { hass: { attribute: false } };
  declare hass?: Hass;

  static styles = css`
    :host {
      display: block;
      min-height: 100vh;
      padding: 16px;
      box-sizing: border-box;
      background: var(--primary-background-color);
      color: var(--primary-text-color);
      font-family: var(--ha-font-family-body, sans-serif);
    }
  `;

  render() {
    if (!this.hass) return html`<h1>My Home</h1><p>Waiting for Home Assistant…</p>`;
    return html`
      <h1>My Home</h1>
      <p>Hello, ${this.hass.user.name}.</p>
      <p>Home Assistant reports ${Object.keys(this.hass.states).length} entities.</p>
    `;
  }
}

customElements.define("my-home-panel", MyHomePanel);
