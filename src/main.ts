import { LitElement, css, html } from "lit";

// Entry element for the Home Assistant panel_custom registration.
class HaPanelHome extends LitElement {
  static styles = css`
    :host {
      display: block;
      padding: 16px;
    }
  `;

  render() {
    return html`<h1>HA Panel</h1>`;
  }
}

customElements.define("ha-panel-home", HaPanelHome);
