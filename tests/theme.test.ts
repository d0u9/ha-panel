import { expect, it } from "vitest";
import theme from "../src/theme/tokens.css?raw";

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
