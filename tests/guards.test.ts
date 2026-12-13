import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { expect, it } from "vitest";
import { subpages } from "../src/app/registry";

const sources = readdirSync("src", { recursive: true })
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
  .map((file) => ({ file, code: readFileSync(resolve("src", file), "utf8") }));

function imports(file: string, code: string) {
  const specifiers = code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.[^"']+)["']/g);
  return Array.from(specifiers, ([, specifier]) =>
    relative("src", resolve("src", dirname(file), specifier)),
  );
}

it("keeps subpage IDs and tags unique", () => {
  expect(new Set(subpages.map((page) => page.id)).size).toBe(subpages.length);
  expect(new Set(subpages.map((page) => page.element)).size).toBe(subpages.length);
});

it("allows only the registry to import pages, including from other pages", () => {
  const violations = sources.filter(
    ({ file, code }) =>
      file !== "app/registry.ts" &&
      imports(file, code).some((target) => /^pages(?:\/|$)/.test(target)),
  );
  expect(violations.map(({ file }) => file)).toEqual([]);
});

it("keeps widget and binding imports independent of data and pages", () => {
  const violations = sources.filter(
    ({ file, code }) =>
      /^(widgets|binding)\//.test(file) &&
      imports(file, code).some((target) => /^(data|pages)(?:\/|$)/.test(target)),
  );
  expect(violations.map(({ file }) => file)).toEqual([]);
});

it("reserves ha- custom element names for Home Assistant", () => {
  expect(subpages.map(({ element }) => element).filter((tag) => tag.startsWith("ha-"))).toEqual([]);
  const violations = sources.filter(({ code }) =>
    /customElements\.define\s*\(\s*["'`]ha-/.test(code),
  );
  expect(violations.map(({ file }) => file)).toEqual([]);
});
