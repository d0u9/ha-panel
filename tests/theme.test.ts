import { expect, it } from "vitest";
import {
  defaultLabelSize,
  isLabelSize,
  labelSizes,
} from "../src/pages/environment/markers/display";
import theme from "../src/theme/tokens.css?raw";
import { seriesDash } from "../src/widgets/chart/series";

const modes = ["light", "dark"] as const;
type Mode = (typeof modes)[number];

function palette(mode: Mode) {
  const selector = mode === "light" ? ".panel-theme {" : ".panel-theme.dark {";
  const block = theme.split(selector)[1]?.split("}")[0];
  if (!block) throw new Error(`Missing ${mode} palette.`);
  return block;
}

function color(mode: Mode, role: string) {
  const match = palette(mode).match(new RegExp(`--panel-${role}: *#([0-9a-fA-F]{6});`));
  if (!match) throw new Error(`Missing six-digit ${mode} color for ${role}.`);
  return match[1];
}

function luminance(hex: string) {
  const linear = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(mode: Mode, foreground: string, background: string) {
  const a = luminance(color(mode, foreground));
  const b = luminance(color(mode, background));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

it.each(modes)("%s palette uses the matching native color scheme", (mode) => {
  expect(palette(mode)).toContain(`color-scheme: ${mode};`);
});

it("defines the same color and colored elevation roles in both palettes", () => {
  const roles = (mode: Mode) =>
    Array.from(
      palette(mode).matchAll(/(--panel-[\w-]+):[^;\n]*#[0-9a-fA-F]+;/g),
      (match) => match[1],
    ).sort();
  expect(roles("dark")).toEqual(roles("light"));
  expect(roles("light")).toContain("--panel-backdrop");
});

it.each(
  modes.flatMap((mode) =>
    ["text", "muted", "accent"].flatMap((foreground) =>
      ["background", "surface", "accent-soft", "canvas"].map(
        (background) => [mode, foreground, background] as const,
      ),
    ),
  ),
)("%s keeps %s readable on %s", (mode, foreground, background) => {
  expect(contrast(mode, foreground, background)).toBeGreaterThanOrEqual(4.5);
});

it.each(modes)("%s keeps action and chart text readable on the accent", (mode) => {
  expect(contrast(mode, "surface", "accent")).toBeGreaterThanOrEqual(4.5);
  expect(contrast(mode, "accent-soft", "accent")).toBeGreaterThanOrEqual(4.5);
});

it.each(modes)("%s keeps a sign readable", (mode) => {
  expect(contrast(mode, "alert-ink", "alert")).toBeGreaterThanOrEqual(7);
});

// In dark mode both are bright: there the symbol and the shape tell them apart.
it("keeps a sign apart from the accent by brightness alone in light mode", () => {
  expect(contrast("light", "alert", "accent")).toBeGreaterThanOrEqual(3);
});

it("gives no two chart lines the same colour and dashes", () => {
  const colours = 6;
  const lines = Array.from({ length: 24 }, (_, index) => `${index % colours}/${seriesDash(index)}`);
  expect(new Set(lines).size).toBe(lines.length);
  expect(new Set([0, 1, 2, 3, 4, 5].map((index) => seriesDash(index).join())).size).toBe(6);
});

it("defines one complete theme preset for every floor-plan label size choice", () => {
  const presets = Array.from(
    theme.matchAll(/\.floor-plan-canvas\[data-label-size="([^"]+)"\] *\{([^}]+)\}/g),
  );
  expect(presets.map((match) => match[1])).toEqual(Object.keys(labelSizes));
  for (const [, , rules] of presets) {
    for (const role of [
      "primary-size",
      "secondary-size",
      "icon-size",
      "min-size",
      "padding",
      "group-padding",
    ]) {
      expect(rules).toContain(`--marker-${role}:`);
    }
  }
  expect(defaultLabelSize).toBe("small");
  expect(isLabelSize(defaultLabelSize)).toBe(true);
  expect(isLabelSize("unexpected")).toBe(false);
});

it.each(modes)("%s keeps chart comparison lines visible on the chart surface", (mode) => {
  for (const role of [
    "chart-series-2",
    "chart-series-3",
    "chart-series-4",
    "chart-series-5",
    "chart-series-6",
  ]) {
    expect(contrast(mode, role, "surface")).toBeGreaterThanOrEqual(3);
  }
});
