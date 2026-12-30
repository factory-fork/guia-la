// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlacePhoto } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { LocaleProvider } from "@/i18n/provider";

vi.mock("expo-router", () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement("a", { href }, children),
}));

const { PlacePhotos } = await import("./place-photos");
const [fixture] = loadFixture("cotijuba", "places");

const photo = {
  file: "praia.jpg",
  width: 1600,
  height: 1200,
  alt: { "pt-BR": "Areia clara e árvores", en: "Pale sand and trees" },
  caption: { "pt-BR": "Maré baixa", en: "Low tide at dusk" },
  credit: "Nome de Exemplo",
  license: "Used with permission",
  checkedAt: "2026-12-20",
} as PlacePhoto;

const mounted: ReturnType<typeof renderWithTheme>[] = [];
afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()?.unmount();
  }
});

describe("PlacePhotos lightbox short-viewport layout", () => {
  it("constrains the image to the remaining dialog area inside a scrollable content container", () => {
    const handle = renderWithTheme(
      <LocaleProvider locale="en">
        <PlacePhotos
          place={{ ...fixture, photos: [photo] }}
          defaultLocale="pt-BR"
          offline
        />
      </LocaleProvider>,
    );
    mounted.push(handle);

    const trigger = handle.container.querySelector<HTMLElement>(
      '[data-testid="place-photo-open-0"]',
    )!;
    act(() => trigger.click());

    const content = document.querySelector<HTMLElement>(
      '[data-testid="place-photo-lightbox-content"]',
    );
    expect(content).not.toBeNull();
    const contentStyle = getComputedStyle(content!);
    expect(contentStyle.minHeight).toBe("0px");
    expect(contentStyle.overflowY).toBe("auto");

    const image = document.querySelector<HTMLImageElement>(
      '[data-testid="place-photo-lightbox-image"]',
    )!;
    expect(image.style.maxHeight).toBe("100%");
    expect(image.style.maxHeight).not.toBe("70vh");
    expect(image.style.minHeight).toBe("0px");
    expect(image.style.flexShrink).toBe("1");
  });
});
