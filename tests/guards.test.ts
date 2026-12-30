import { parseSync } from "vite";
import { expect, it } from "vitest";
import preview from "../dev/preview/config.json";
import integration from "../integration/ha_panel/__init__.py?raw";
import backendApi from "../integration/ha_panel/api.py?raw";
import backendControls from "../integration/ha_panel/controls.py?raw";
import backendDistribution from "../integration/ha_panel/distribution.py?raw";
import { subpages } from "../src/app/registry";
import { groupBy } from "../src/core/group";

// Source text of every module under src/, keyed by its path inside src/.
const raw = import.meta.glob<string>("../src/**/*.{ts,tsx,js,jsx,css}", {
  query: "?raw",
  import: "default",
  eager: true,
});
const sources = Object.entries(raw).map(([key, code]) => ({
  file: key.replace("../src/", ""),
  code,
}));

// Paths inside src/ that a module imports through relative specifiers.
function imports(file: string, code: string) {
  const specifiers = code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.[^"']+)["']/g);
  return Array.from(specifiers, ([, specifier]) =>
    new URL(specifier, `file:///src/${file}`).pathname.replace("/src/", ""),
  );
}

function violations(source: RegExp, target: RegExp, except: string[] = []) {
  return sources
    .filter(({ file }) => source.test(file) && !except.includes(file))
    .filter(({ file, code }) => imports(file, code).some((path) => target.test(path)))
    .map(({ file }) => file);
}

it("reads the source tree", () => {
  expect(sources.map(({ file }) => file)).toContain("app/registry.ts");
});

it("keeps subpage IDs unique", () => {
  expect(new Set(subpages.map((page) => page.id)).size).toBe(subpages.length);
});

it("mounts every standalone page in the integration and the preview", () => {
  const mounted = Array.from(
    integration.matchAll(/\("ha-panel-[a-z-]+", "([a-z-]+)"\)/g),
    (match) => match[1],
  ).sort();
  const standalone = subpages.filter((page) => page.standalone).map(({ id }) => id);
  expect(mounted).toEqual([...standalone].sort());
  const previewed = Object.values(preview.panels).flatMap(({ config }) =>
    "entry" in config.ha_panel ? [config.ha_panel.entry] : [],
  );
  expect(previewed.sort()).toEqual(mounted);
});

it("keeps Mobile App integration selection in its own subpage", () => {
  expect(
    sources
      .filter(
        ({ file, code }) =>
          !file.startsWith("pages/app-devices/") && /["']mobile_app["']/.test(code),
      )
      .map(({ file }) => file),
  ).toEqual([]);
});

it("allows only the registry to import a subpage entry point", () => {
  expect(
    violations(/./, /^pages\/[^/]+(?:\/index(?:\.[jt]sx?)?)?\/?$/, ["app/registry.ts"]),
  ).toEqual([]);
});

it("keeps page internals private to their own subpage", () => {
  const violations = sources.filter(({ file, code }) =>
    imports(file, code).some((target) => {
      const page = /^pages\/[^/]+\//.exec(target)?.[0];
      const entryPoint = /^pages\/[^/]+\/index(?:\.[jt]sx?)?$/.test(target);
      return page && !file.startsWith(page) && !(entryPoint && file === "app/registry.ts");
    }),
  );
  expect(violations.map(({ file }) => file)).toEqual([]);
});

it("shares a component through the theme only when a second page or layer uses it", () => {
  const user = (file: string) => /^pages\/[^/]+|^[^/]+/.exec(file)?.[0];
  const single = sources
    .map(({ file }) => file)
    .filter((file) => /^theme\/.*\.tsx$/.test(file))
    .filter((component) => {
      const path = component.replace(/\.tsx$/, "");
      const users = sources.filter(({ file, code }) => imports(file, code).includes(path));
      return new Set(users.map(({ file }) => user(file))).size < 2;
    });
  expect(single).toEqual([]);
});

it("keeps widget and binding imports independent of data and pages", () => {
  expect(violations(/^(widgets|binding)\//, /^(data|pages|ha|backend)(\/|$)/)).toEqual([]);
});

it("keeps core free of other layers and data free of the shell", () => {
  expect(violations(/^core\//, /^(?!core\/)/)).toEqual([]);
  expect(violations(/^data\//, /^(app|pages|widgets|binding)(\/|$)/)).toEqual([]);
  expect(violations(/^ha\//, /^(?!(?:core|ha)\/)/)).toEqual([]);
  expect(violations(/^backend\//, /^(?!(?:core|ha\/channel$|backend)(?:\/|$))/)).toEqual([]);
});

it("defines custom elements only through defineElement", () => {
  const direct = sources.filter(
    ({ file, code }) => file !== "core/elements.ts" && /customElements\.define\s*\(/.test(code),
  );
  expect(direct.map(({ file }) => file)).toEqual([]);
});

it("reserves ha- custom element names for Home Assistant", () => {
  const literal = sources.filter(({ code }) => /defineElement\s*\(\s*["'`]ha-/.test(code));
  expect(literal.map(({ file }) => file)).toEqual([]);
});

it("keeps Home Assistant behind the compatibility layer; only the element HA mounts hands it over", () => {
  const outside = sources.filter(({ file }) => !file.startsWith("ha/"));
  const library = /home-assistant-js-websocket|\.\s*connection\b/;
  const object = /\bhass\b|\bHass[A-Z]\w*|\buseHassStore\b|\bcreateHassStore\b|\bis_admin\b/;
  const page = /["'`]\/config\//;
  expect(
    outside
      .filter(
        ({ file, code }) =>
          library.test(code) || page.test(code) || (file !== "main.tsx" && object.test(code)),
      )
      .map(({ file }) => file),
  ).toEqual([]);
  expect(
    violations(/^(?!ha\/|main\.tsx$)/, /^ha\/(?:context|entity|hass-store|host|list)$/),
  ).toEqual([]);
});

it("keeps HA state interpretation and raw entity metadata in the compatibility layer", () => {
  const protocol =
    /\.\s*(?:attributes|entity_id|device_class|unit_of_measurement|state_class)\b|["'](?:on|off|unknown|unavailable)["']/;
  expect(
    sources
      .filter(({ file, code }) => !file.startsWith("ha/") && protocol.test(code))
      .map(({ file }) => file),
  ).toEqual([]);
});

it("resolves entity targets at runtime and keeps service calls out of the browser", () => {
  const literalEntity = /(["'`])([a-z0-9_]+\.[a-z0-9_]+)\1/g;
  // Names of documents that read like an entity.
  const files: Record<string, string> = {
    "pages/environment/adapters/homedash.ts": "layout.json",
    "data/device-rules.ts": "devices.json",
    "data/entity-policy.ts": "entities.json",
  };
  const rawService = /["']call_service["']/;
  expect(
    sources
      .filter(
        ({ file, code }) =>
          Array.from(code.matchAll(literalEntity), (match) => match[2]).some(
            (value) => value !== files[file],
          ) ||
          rawService.test(code) ||
          /\.\s*callService\s*\(/.test(code),
      )
      .map(({ file }) => file),
  ).toEqual([]);
});

it("keeps the production module independent of the local preview and fixtures", () => {
  expect(violations(/./, /^\/(?:dev|examples)\//)).toEqual([]);
  expect(
    sources
      .filter(({ code }) => /ha-embed-provider|demo\.home-assistant\.io/.test(code))
      .map(({ file }) => file),
  ).toEqual([]);
});

it("centralizes dark mode in the host and theme instead of per-page overrides", () => {
  expect(
    sources
      .filter(
        ({ file, code }) =>
          file !== "main.tsx" &&
          file !== "ha/session.ts" &&
          !file.startsWith("theme/") &&
          /\buseDarkMode\b|\.\s*darkMode\b|\bdark:/.test(code),
      )
      .map(({ file }) => file),
  ).toEqual([]);
});

it("requires Canvas components to observe the shared theme mode", () => {
  expect(
    sources
      .filter(
        ({ file, code }) =>
          !file.startsWith("theme/") && /<canvas\b/.test(code) && !/\buseThemeMode\s*\(/.test(code),
      )
      .map(({ file }) => file),
  ).toEqual([]);
});

it("keeps portal targets inside the shadow root", () => {
  const body =
    /\bdocument\s*(?:\?\.\s*|\.\s*)body\b|\bdocument\s*(?:\?\.\s*)?\[\s*["']body["']\s*\]/;
  expect(sources.filter(({ code }) => body.test(code)).map(({ file }) => file)).toEqual([]);
});

it("keeps Home Assistant variables and raw colors out of component code", () => {
  const color = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
  const haVariable =
    /--(?:ha-|primary-|secondary-|accent-color|card-background-color|divider-color)/;
  expect(
    sources
      .filter(
        ({ file, code }) =>
          !file.startsWith("theme/") && (color.test(code) || haVariable.test(code)),
      )
      .map(({ file }) => file),
  ).toEqual([]);
});

it("uses only design system palette, typography, radius and elevation utilities outside the theme", () => {
  const palette =
    /\b(?:bg|text|border|ring|outline|divide|fill|stroke|from|via|to)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/;
  const arbitrary = /\b(?:bg|text|font|tracking|border|ring|outline|fill|stroke|shadow)-\[/;
  const localGeometry =
    /\brounded-(?!(?:control|surface)\b)[\w-]+|\bshadow-(?:2xs|xs|sm|md|lg|xl|2xl|inner|none)\b/;
  const localSpacing = /\b(?:[pm][trblxy]?|gap(?:-[xy])?|space-[xy])-\[/;
  const otherTypography = /\b(?:text-(?:lg|[3-9]xl)|font-serif)\b/;
  const literalCanvas =
    /\b(?:font|fillStyle|strokeStyle)\s*=\s*["'`]|["'`]\d+(?:\.\d+)?(?:px|em|rem)\s+[\w-]+["'`]/;
  expect(
    sources
      .filter(
        ({ file, code }) =>
          !file.startsWith("theme/") &&
          (file.endsWith(".css") ||
            palette.test(code) ||
            arbitrary.test(code) ||
            localGeometry.test(code) ||
            localSpacing.test(code) ||
            otherTypography.test(code) ||
            literalCanvas.test(code)),
      )
      .map(({ file }) => file),
  ).toEqual([]);
});

it("only the compatibility layer opens HA message subscriptions and requests", () => {
  const calls = sources.filter(
    ({ file, code }) =>
      !file.startsWith("ha/") &&
      /\.\s*(?:subscribeMessage|subscribeEvents|sendMessagePromise)\s*(?:<[^>]*>)?\s*\(/.test(code),
  );
  expect(calls.map(({ file }) => file)).toEqual([]);
});

it("keeps HA registry commands and events in the registry collection", () => {
  const protocol =
    /config\/(?:entity|device|area|label)_registry\/list|(?:entity|device|area|label)_registry_updated/;
  expect(
    sources
      .filter(({ file, code }) => file !== "ha/registries.ts" && protocol.test(code))
      .map(({ file }) => file),
  ).toEqual([]);
});

it("keeps the HomeDash wire format behind the Environment adapter", () => {
  const base = "pages/environment/";
  const allowed = ["index.ts", "layout.ts", "transfer.ts"].map((file) => base + file);
  expect(
    violations(
      /^pages\/environment\//,
      /^pages\/environment\/(adapters\/|layout(?:\.ts)?$)/,
      allowed,
    ),
  ).toEqual([]);
  expect(
    sources
      .filter(
        ({ file, code }) =>
          file.startsWith(base) &&
          !file.startsWith(`${base}adapters/`) &&
          /\b(?:floorplan|refs)\s*[:.]|\.(?:floorplan|refs)\b|["']layout\.json["']/.test(code),
      )
      .map((s) => s.file),
  ).toEqual([]);
  expect(violations(/^pages\/environment\/layout\//, /^(?!pages\/environment\/layout\/)/)).toEqual(
    [],
  );
});

it("draws save and discard buttons only through SaveActions", () => {
  const own = sources.filter(
    ({ file, code }) =>
      file !== "theme/SaveActions.tsx" &&
      /import\s*\{[^}]*\b(?:Save|RotateCcw)\b[^}]*\}\s*from\s*["']lucide-react["']/.test(code),
  );
  expect(own.map(({ file }) => file)).toEqual([]);
});

it("takes files only through FileButton", () => {
  const own = sources.filter(
    ({ file, code }) => file !== "theme/FileButton.tsx" && /type=\{?["']file["']/.test(code),
  );
  expect(own.map(({ file }) => file)).toEqual([]);
});

it("keeps the panel API in its own modules, the same on both sides", () => {
  const path = /["'`]\/?(?:api\/)?ha_panel\//;
  expect(sources.filter(({ code }) => path.test(code)).map(({ file }) => file)).toEqual([
    "backend/api.ts",
  ]);
  expect(
    sources
      .filter(
        ({ file, code }) =>
          file.startsWith("backend/") && /home-assistant-js-websocket|\bhass\b/i.test(code),
      )
      .map(({ file }) => file),
  ).toEqual([]);
  const messages = (code: string) =>
    Array.from(code.matchAll(/["'](ha_panel\/[a-z_]+)["']/g), ([, message]) => message).sort();
  expect(messages(sources.map(({ code }) => code).join("\n"))).toEqual(
    messages(backendApi + backendControls + backendDistribution),
  );
});

it("writes diagnostics only through the logger that main.tsx binds", () => {
  const using = (pattern: RegExp) =>
    sources.filter(({ code }) => pattern.test(code)).map(({ file }) => file);
  expect(using(/\bconsole\s*\./)).toEqual(["app/console-logger.ts"]);
  expect(using(/\bconsoleLogger\b/).sort()).toEqual(["app/console-logger.ts", "main.tsx"]);
  expect(using(/\.catch\(\s*\(\)\s*=>/)).toEqual([]);
  expect(using(/\berror: String\(/)).toEqual([]);
});

it("keeps text shown to users in the locale catalogs", () => {
  const attribute = /\b(?:aria-label|title|placeholder|alt)=(?:"[^"]*[A-Za-z]|\{`[A-Z])/;
  const property = /\b(?:title|label): "[^"]*[A-Za-z]/;
  const element = /<\/?[a-z][^<>]*(?<!=)>\s*[A-Z][a-z]+[^<>{}=;()]*(?:<\/|\{)/;
  const call = /\b(?:notice|setNotice|setError)\("[^"]/;
  const line = /^\s+[A-Z][a-z]+(?: [a-z]+)*(?:[.…]| \{.*)?$/m;
  expect(
    sources
      .filter(
        ({ file }) =>
          file.endsWith(".tsx") ||
          /^pages\/environment\/(?:entities|editor\/useLayoutEditor)\.ts$/.test(file),
      )
      .filter(({ code }) =>
        [attribute, property, element, line, call].some((text) => text.test(code)),
      )
      .map(({ file }) => file),
  ).toEqual([]);
});

it("changes the browser's history entry only through the view state, and uses no browser storage", () => {
  const using = (pattern: RegExp) =>
    sources.filter(({ code }) => pattern.test(code)).map(({ file }) => file);
  expect(using(/\b(?:replaceState|pushState|history\.state)\b/)).toEqual(["core/view-state.ts"]);
  expect(using(/\b(?:localStorage|sessionStorage|indexedDB)\b/)).toEqual([]);
});

it("follows outside state only through the shared hooks", () => {
  const found = sources.filter(({ code }) => /\buseSyncExternalStore\b/.test(code));
  expect(found.map(({ file }) => file).filter((file) => !file.startsWith("ha/"))).toEqual([
    "core/channel.ts",
  ]);
});

it("keeps no mutable state at module level", () => {
  const mutable = /^(?:export )?(?:let |const \w+(?::[^=]+)? = new (?:Weak)?(?:Map|Set)\b)/m;
  expect(sources.filter(({ code }) => mutable.test(code)).map(({ file }) => file)).toEqual([]);
});

it("computes shared facts only in their owner", () => {
  const owners: readonly [RegExp, string][] = [
    [/\binstanceof Error\b/, "core/error.ts"],
    [/\.split\("\."/, "core/entity.ts"],
    [/\[a-z0-9_\]\+\\\.\[a-z0-9_\]/, "core/entity.ts"],
    [/\bdateStyle\b|\.toLocaleString\(/, "theme/DateTime.tsx"],
    [/\.replace\(\s*["'`]\{|\\\{\(\\w\+\)/, "core/text.ts"],
    [/\bextends Component\b/, "core/ErrorBoundary.tsx"],
  ];
  for (const [fact, owner] of owners)
    expect(sources.filter(({ code }) => fact.test(code)).map(({ file }) => file)).toEqual([owner]);
});

type Node = Record<string, unknown> & { type: string; start: number; end: number };

/** Every node below a value, itself included. */
function nodes(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (typeof value !== "object" || value === null) return [];
  const below = Object.values(value).flatMap(nodes);
  return "type" in value ? [value as Node, ...below] : below;
}

/** A node without its positions and names of its own, so equal code compares equal. */
function shape(node: unknown) {
  return JSON.stringify(node, (key, value) =>
    ["start", "end", "range", "loc"].includes(key) ? undefined : value,
  );
}

const parsed = sources
  .filter(({ file }) => /\.tsx?$/.test(file))
  .map(({ file, code }) => ({ file, code, nodes: nodes(parseSync(file, code).program) }));

function repeated(entries: readonly (readonly [string, string])[]) {
  return Array.from(groupBy(entries, ([body]) => body).values())
    .filter((group) => group.length > 1)
    .map((group) => group.map(([, place]) => place));
}

const line = (code: string, node: Node) => code.slice(0, node.start).split("\n").length;

// Biome's limit leaves out JSX lines, so every function is measured here.
it("keeps functions within 60 lines, markup included", () => {
  const long = parsed.flatMap(({ file, code, nodes }) =>
    nodes
      .filter(({ type }) => /^(?:Function|ArrowFunction)/.test(type))
      .filter(({ start, end }) => code.slice(start, end).split("\n").length > 60)
      .map((node) => `${file}:${line(code, node)}`),
  );
  expect(parsed.length).toBeGreaterThan(100);
  expect(long).toEqual([]);
});

it("writes no function body and no record shape twice", () => {
  const bodies = parsed.flatMap(({ file, code, nodes }) =>
    nodes
      .filter(({ type }) => type === "BlockStatement")
      .filter((node) => (node.body as unknown[]).length > 1)
      .map((node) => [shape(node), `${file}:${line(code, node)}`] as const),
  );
  const records = parsed.flatMap(({ file, code, nodes }) =>
    nodes
      .filter(({ type }) => type === "TSInterfaceBody" || type === "TSTypeLiteral")
      .map((node) => ({ node, members: (node.body ?? node.members) as unknown[] }))
      .filter(({ members }) => members.length > 2)
      .map(
        ({ node, members }) =>
          [JSON.stringify(members.map(shape).sort()), `${file}:${line(code, node)}`] as const,
      ),
  );
  expect(repeated(bodies)).toEqual([]);
  expect(repeated(records)).toEqual([]);
});
