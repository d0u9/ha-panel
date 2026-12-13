import { css } from "lit";

export const styles = css`
  :host { display: flex; flex-direction: column; min-height: 0; }
  header, .actions, .filters, .entities li {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--ha-space-2);
  }
  header { justify-content: space-between; margin-block-end: var(--ha-space-3); }
  h1 { margin: 0; font-size: var(--ha-font-size-xl); }
  .workspace {
    display: grid;
    flex: 1;
    min-height: 0;
    grid-template-rows: minmax(0, 1fr);
    gap: var(--ha-space-4);
  }
  .workspace.editing.narrow { grid-template-rows: minmax(0, 1fr) minmax(0, 1fr); }
  aside { display: flex; flex-direction: column; min-height: 0; }
  .workspace.editing:not(.narrow) { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }
  .plan-viewport {
    container-type: size;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: safe center;
    overflow: clip;
  }
  .plan-viewport[data-zoomed="true"] {
    overflow: auto;
    scrollbar-width: none;
    overscroll-behavior: contain;
    cursor: grab;
    user-select: none;
  }
  .plan-viewport[data-zoomed="true"]:active { cursor: grabbing; }
  .plan {
    position: relative;
    inline-size: calc(min(100cqw, 100cqh * var(--plan-aspect)) * var(--plan-zoom));
  }
  img { display: block; width: 100%; height: auto; }
  .marker {
    position: absolute;
    transform: translate(-50%, -50%);
    white-space: nowrap;
    border-color: var(--primary-color);
    z-index: 1;
  }
  .placing img { cursor: crosshair; }
  .editing .marker { touch-action: none; cursor: grab; }
  .marker:is(:hover, :focus) { z-index: 2; }
  .muted { color: var(--secondary-text-color); }
  .tooltip {
    display: none;
    position: absolute;
    inset-block-end: 100%;
    inset-inline-start: 50%;
    transform: translateX(-50%);
    background: var(--primary-background-color);
    border: 1px solid var(--divider-color);
    padding: var(--ha-space-2);
    pointer-events: none;
  }
  .marker:is(:hover, :focus) .tooltip { display: block; }
  button, input {
    font: inherit;
    color: inherit;
    background: var(--card-background-color);
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-border-radius-sm);
    padding: var(--ha-space-2);
  }
  button:not(:disabled) { cursor: pointer; }
  button:disabled { opacity: var(--ha-opacity-disabled); }
  button[aria-pressed="true"] { border-color: var(--primary-color); color: var(--primary-color); }
  input { width: 100%; box-sizing: border-box; }
  .filters, .entities { margin-block: var(--ha-space-2); }
  .entities { list-style: none; padding: 0; min-height: 0; overflow: auto; }
  .entities li { margin-block-end: var(--ha-space-2); }
  .entity { flex: 1; text-align: start; min-inline-size: 0; overflow-wrap: anywhere; }
  .entity > * { display: block; }
  .badge { color: var(--secondary-text-color); }
`;
