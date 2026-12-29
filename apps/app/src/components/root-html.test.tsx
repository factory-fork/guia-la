// @vitest-environment happy-dom
import { createRequire } from "node:module";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { themePresets } from "@guia-la/ui/src/theme/presets";

const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

const state = vi.hoisted(() => ({
  destinationId: "cotijuba" as "cotijuba" | "serra",
}));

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
  currentFixtureDestinationKey: () => state.destinationId,
}));

const { default: RootHtml } = await import("@/app/+html");

describe("RootHtml PWA head tags", () => {
  it.each([
    ["cotijuba", "Cotijuba"],
    ["serra", "Serra Vidraça"],
  ] as const)(
    "emits manifest, icon, capability, title, and token theme-color tags for %s",
    (destinationId, expectedName) => {
      state.destinationId = destinationId;
      const html = renderToStaticMarkup(
        <RootHtml pathname="/pt-BR">
          <div />
        </RootHtml>,
      );
      const doc = new DOMParser().parseFromString(html, "text/html");
      const colors = themePresets[destinationId].colors;

      expect(
        doc.querySelector('link[rel="manifest"]')?.getAttribute("href"),
      ).toBe("/manifest.webmanifest");
      expect(
        doc.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href"),
      ).toBe("/icons/apple-touch-icon.png");
      expect(
        doc
          .querySelector('meta[name="apple-mobile-web-app-capable"]')
          ?.getAttribute("content"),
      ).toBe("yes");
      expect(
        doc
          .querySelector('meta[name="mobile-web-app-capable"]')
          ?.getAttribute("content"),
      ).toBe("yes");
      expect(
        doc
          .querySelector('meta[name="apple-mobile-web-app-title"]')
          ?.getAttribute("content"),
      ).toBe(expectedName);
      expect(
        doc
          .querySelector(
            'meta[name="theme-color"][media="(prefers-color-scheme: light)"]',
          )
          ?.getAttribute("content"),
      ).toBe(colors.light.primary);
      expect(
        doc
          .querySelector(
            'meta[name="theme-color"][media="(prefers-color-scheme: dark)"]',
          )
          ?.getAttribute("content"),
      ).toBe(colors.dark.background);
    },
  );
});
