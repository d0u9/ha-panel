import { expect, it } from "vitest";
import { subpages } from "../src/app/registry";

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

it("keeps widget and binding imports independent of data and pages", () => {
  expect(violations(/^(widgets|binding)\//, /^(data|pages)(\/|$)/)).toEqual([]);
});

it("keeps core free of other layers and data free of the shell", () => {
  expect(violations(/^core\//, /^(?!core\/)/)).toEqual([]);
  expect(violations(/^data\//, /^(app|pages|widgets|binding)(\/|$)/)).toEqual([]);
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

it("keeps widgets and bindings independent of the HA frontend object", () => {
  const violations = sources.filter(
    ({ file, code }) =>
      /^(widgets|binding)\//.test(file) &&
      /\b(?:hass|useHassStore|useEntity|useEntities|useAllStates|useUser|useDarkMode)\b/.test(code),
  );
  expect(violations.map(({ file }) => file)).toEqual([]);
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

it("only collection modules open HA message subscriptions", () => {
  const calls = sources.filter(
    ({ file, code }) =>
      !file.startsWith("data/collections/") &&
      /\.\s*subscribeMessage\s*(?:<[^>]*>)?\s*\(/.test(code),
  );
  expect(calls.map(({ file }) => file)).toEqual([]);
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
