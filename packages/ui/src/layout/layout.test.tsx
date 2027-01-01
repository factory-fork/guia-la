import { createRequire } from "node:module";
import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import {
  Column,
  Columns,
  FitColumn,
  inset,
  PageColumn,
  WrapGrid,
  WrapStrip,
} from "./components";
import { Button } from "../components/Button";
import { ThemeProvider } from "../theme/ThemeProvider";
import { LAYOUT, layoutCss } from "./layout";

/**
 * The shared widths (issue #286). Failure classes served: a page that picks
 * its own width, a wide rule that changes the phone look, and a layout that
 * only appears after JavaScript starts.
 */
const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

const css = layoutCss({
  light: { focus: "#111111", onBar: "#222222" },
  dark: { focus: "#333333", onBar: "#444444" },
});

/** The rules that are under no width query: what a phone gets. */
function unconditional(sheet: string): string {
  let out = "";
  let depth = 0;
  let skipping = 0;
  let head = "";
  for (const char of sheet) {
    if (char === "{") {
      depth += 1;
      if (!skipping && /@media[^{]*min-width/.test(head)) skipping = depth;
      head = "";
    } else if (char === "}") {
      if (skipping === depth) skipping = 0;
      else if (!skipping) out += char;
      depth -= 1;
      head = "";
      continue;
    } else head += char;
    if (!skipping) out += char;
  }
  return out;
}

describe("LAYOUT", () => {
  it("has the agreed ranges and widths", () => {
    expect(LAYOUT).toMatchObject({
      medium: 768,
      wide: 1024,
      content: 1200,
      text: 640,
      phone: 480,
    });
  });
});

describe("layoutCss", () => {
  it("builds its width queries from the numbers", () => {
    expect(css).toContain("@media screen and (min-width: 768px)");
    expect(css).toContain("@media screen and (min-width: 1024px)");
    expect(css).toContain("1200px");
    expect(css).toContain("640px");
  });

  it("changes no box of a phone: outside a width query only feedback", () => {
    expect(unconditional(css)).not.toMatch(
      /[;{ ](width|max-width|min-width|height|display|flex[a-z-]*|margin[a-z-]*|padding[a-z-]*|position|grid[a-z-]*)\s*:/,
    );
  });

  it("draws a focus ring in the theme's colors, light and dark", () => {
    expect(css).toContain(":focus-visible");
    for (const color of ["#111111", "#222222", "#333333", "#444444"]) {
      expect(css).toContain(color);
    }
    expect(css).toContain("prefers-color-scheme: dark");
  });

  it("names no app view: it styles its own marks only", () => {
    expect(css).not.toContain("data-testid");
  });

  it("draws an inside ring within the view's own edges", () => {
    const rule =
      /\[data-ring="inside"\]:focus-visible\s*\{[^}]*outline-offset:\s*(-\d+)px/.exec(
        css,
      );
    // The ring is 3 px wide, so this far in it cannot stick out.
    expect(Number(rule?.[1])).toBeLessThanOrEqual(-3);
  });

  it("takes a card's own ring away only where the card draws it", () => {
    const at = css.indexOf('[data-ring="card"] > :focus-visible');
    expect(at).toBeGreaterThan(0);
    expect(css.lastIndexOf("@supports selector(:has(*))", at)).toBeGreaterThan(
      css.lastIndexOf("}\n}", at),
    );
  });

  it("gives hover feedback only to a pointer that can hover", () => {
    expect(css).toContain("@media (hover: hover)");
  });

  it("darkens a hovered card whatever the system's setting: cards are light", () => {
    const filters = [...css.matchAll(/filter: brightness\(([\d.]+)\)/g)];
    expect(filters.map((match) => Number(match[1]))).toEqual([0.93]);
  });
});

describe("layout components", () => {
  const html = (element: ReactNode) => renderToStaticMarkup(element);

  it("marks its views in the exported page, before any width is known", () => {
    expect(html(createElement(PageColumn))).toContain('data-layout="page"');
    expect(html(createElement(PageColumn, { width: "text" }))).toContain(
      'data-layout="text"',
    );
    expect(html(createElement(Columns, { from: "wide" }))).toContain(
      'data-layout="columns-wide"',
    );
    expect(html(createElement(Columns))).toContain(
      'data-layout="columns-medium"',
    );
    expect(html(createElement(Column, { sticky: true }))).toContain(
      'data-sticky="true"',
    );
    expect(html(createElement(WrapGrid))).toContain('data-layout="grid"');
    expect(html(createElement(WrapStrip))).toContain('data-layout="strip"');
  });

  it("carries the drawing's ratio to the stylesheet", () => {
    expect(html(createElement(FitColumn, { ratio: 0.5 }))).toMatch(
      /--fit-ratio:\s*0\.5/,
    );
  });

  it("gives the ratio without a unit, so CSS can multiply it", () => {
    expect(html(createElement(FitColumn, { ratio: 0.5 }))).toMatch(
      /--fit-ratio:\s*0\.5(?!px)/,
    );
  });

  it("answers a mouse on a button only while it can be pressed", () => {
    const button = (props: object) =>
      html(
        createElement(
          ThemeProvider,
          null,
          createElement(Button, { label: "Go", ...props }),
        ),
      );
    expect(button({})).toContain('data-hover="card"');
    expect(button({ disabled: true })).not.toContain("data-hover");
    expect(button({ loading: true })).not.toContain("data-hover");
  });

  it("keeps a caller's own marks beside its own", () => {
    const out = html(createElement(Columns, inset));
    expect(out).toContain('data-inset="true"');
    expect(out).toContain('data-layout="columns-medium"');
  });
});
