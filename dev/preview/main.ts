import "../../src/main.tsx";
import entities from "../../examples/entities.json";
import type { PanelHost, PanelRegistry } from "../../src/core/panel";
import config from "./config.json";
import { previewMount, previewSnapshot } from "./host";
import { loadProvider } from "./provider";

const panels: PanelRegistry = config.panels;

function requireElement<T extends HTMLElement>(selector: string) {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing preview element ${selector}.`);
  return element;
}

function mountNavigation(panel: PanelHost) {
  function navigate() {
    const mount = previewMount(panels, location.pathname);
    panel.panel = mount.panel;
    panel.route = mount.route;
  }
  panel.addEventListener("click", (event) => {
    if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = event.composedPath().find((item) => item instanceof HTMLAnchorElement);
    if (!link || link.origin !== location.origin || !previewMount(panels, link.pathname).panel)
      return;
    event.preventDefault();
    history.pushState(null, "", link.href);
    navigate();
  });
  window.addEventListener("popstate", navigate);
  navigate();
  const narrow = matchMedia(`(max-width: ${config.narrowWidth}px)`);
  const resize = () => {
    panel.narrow = narrow.matches;
  };
  narrow.addEventListener("change", resize);
  resize();
}

function syncEntityOptions(select: HTMLSelectElement, ids: string[]) {
  const selected = select.value;
  if (
    ids.length === select.options.length &&
    ids.every((id, index) => select.options[index].value === id)
  ) {
    return false;
  }
  select.replaceChildren(...ids.map((id) => new Option(id, id)));
  if (ids.includes(selected)) select.value = selected;
  return selected !== select.value;
}

async function start() {
  const panel = requireElement<PanelHost>("hapanel-root");
  mountNavigation(panel);
  const form = requireElement<HTMLFormElement>("#state-form");
  const entity = requireElement<HTMLSelectElement>('[name="entity"]');
  const state = requireElement<HTMLInputElement>('[name="state"]');
  const admin = requireElement<HTMLInputElement>('[name="admin"]');
  const dark = requireElement<HTMLInputElement>('[name="dark"]');
  const status = requireElement<HTMLOutputElement>("#status");
  const provider = await loadProvider(config.providerModule, entities);
  let user = { id: config.userId, is_admin: admin.checked };
  let themes = { darkMode: dark.checked };
  const showState = () => {
    state.value = provider.hass.states[entity.value]?.state ?? "";
  };
  const publish = () => {
    const hass = provider.hass;
    panel.hass = previewSnapshot(hass, { panels, user, themes });
    if (syncEntityOptions(entity, Object.keys(hass.states).sort())) showState();
  };
  entity.addEventListener("change", showState);
  provider.addEventListener("states-changed", publish);
  admin.addEventListener("change", () => {
    user = { id: config.userId, is_admin: admin.checked };
    publish();
  });
  dark.addEventListener("change", () => {
    themes = { darkMode: dark.checked };
    document.documentElement.dataset.theme = dark.checked ? "dark" : "light";
    publish();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const hass = provider.hass;
    const target = Object.hasOwn(hass.states, entity.value) && hass.mockEntities[entity.value];
    if (!target) {
      status.textContent = "Entity no longer available for a demo state update.";
      return;
    }
    target.update({ state: state.value });
    status.textContent = "Official HA demo data";
  });
  document.documentElement.dataset.theme = dark.checked ? "dark" : "light";
  publish();
  form.hidden = false;
  status.textContent = "Official HA demo data";
}

void start().catch((error: unknown) => {
  const status = requireElement<HTMLOutputElement>("#status");
  status.textContent = `Preview failed: ${String(error)}`;
});
