// @vitest-environment happy-dom
import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { themePresets } from "@guia-la/ui/theme/presets";

/**
 * The shell of every page (issue #286). Failure classes served: an exported
 * page without the wide rules, which would show the phone column until (or
 * after) JavaScript starts.
 */
const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

vi.mock("expo-router/html", () => ({
  ScrollViewStyleReset: () => null,
  useServerDocumentContext: () => ({
    bodyAttributes: {},
    bodyNodes: null,
    headNodes: null,
    htmlAttributes: {},
  }),
}));

vi.mock("@/data/destination", () => ({
  currentFixtureDestinationKey: () => "cotijuba",
}));

const { default: RootHtml } = await import("@/app/+html");

describe("the exported shell", () => {
  it("carries the wide layout's rules in the theme's colors", () => {
    const html = renderToStaticMarkup(
      <RootHtml pathname="/en">
        <div />
      </RootHtml>,
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const sheet = [...doc.querySelectorAll("head style")]
      .map((node) => node.textContent)
      .join("\n");

    expect(sheet).toContain("@media screen and (min-width: 768px)");
    expect(sheet).toContain("@media screen and (min-width: 1024px)");
    expect(sheet).toContain(themePresets.cotijuba.colors.light.focus);
  });
});
