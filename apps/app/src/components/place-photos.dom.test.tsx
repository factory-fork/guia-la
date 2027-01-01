// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Locale, PlacePhoto } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { LocaleProvider } from "@/i18n/provider";

vi.mock("expo-router", () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement("a", { href }, children),
}));

const { PlacePhotos } = await import("./place-photos");
const [fixture] = loadFixture("cotijuba", "places");

const photo: PlacePhoto = {
  file: "praia.jpg",
  width: 1600,
  height: 1200,
  alt: { "pt-BR": "Areia clara e árvores", en: "Pale sand and trees" },
  credit: "Nome de Exemplo",
  license: "Used with permission",
  checkedAt: "2026-12-20",
};

const captionedPhoto = {
  ...photo,
  caption: {
    "pt-BR": "Pôr do sol na maré baixa",
    en: "Sunset at low tide",
  },
} as PlacePhoto;

const secondPhoto = {
  ...photo,
  file: "trilha.jpg",
  alt: { "pt-BR": "Trilha sombreada", en: "Shaded trail" },
  caption: {
    "pt-BR": "Caminho para a praia",
    en: "Path to the beach",
  },
  credit: "Autor Dois",
  sourceUrl: "https://example.org/trilha",
} as PlacePhoto;

type MediaListener = (event: MediaQueryListEvent) => void;
let reducedMotionMatches = false;
let mediaListeners: MediaListener[] = [];

function setReducedMotion(next: boolean) {
  reducedMotionMatches = next;
  for (const listener of [...mediaListeners]) {
    listener({ matches: next } as MediaQueryListEvent);
  }
}

beforeEach(() => {
  reducedMotionMatches = false;
  mediaListeners = [];
  window.matchMedia = ((query: string) => ({
    matches: /prefers-reduced-motion/.test(query)
      ? reducedMotionMatches
      : false,
    media: query,
    onchange: null,
    addEventListener: (type: string, listener: MediaListener) => {
      if (type === "change") mediaListeners.push(listener);
    },
    removeEventListener: (type: string, listener: MediaListener) => {
      if (type === "change") {
        mediaListeners = mediaListeners.filter((item) => item !== listener);
      }
    },
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

const mounted: Array<ReturnType<typeof renderWithTheme>> = [];
afterEach(() => {
  while (mounted.length > 0) {
    mounted.pop()?.unmount();
  }
});

const show = async (node: ReactNode, locale: Locale = "en") => {
  const handle = renderWithTheme(
    <LocaleProvider locale={locale}>{node}</LocaleProvider>,
  );
  mounted.push(handle);
  return handle.container;
};

const photos = (list: PlacePhoto[], locale?: Locale, offline?: boolean) =>
  show(
    <PlacePhotos
      place={{ ...fixture, photos: list }}
      defaultLocale="pt-BR"
      offline={offline}
    />,
    locale,
  );

describe("PlacePhotos", () => {
  it("shows each photo with its description and its author", async () => {
    const container = await photos([photo, { ...photo, file: "trilha.jpg" }]);
    const images = [...container.querySelectorAll("img")];
    expect(images.map((image) => image.getAttribute("src"))).toEqual([
      "/photos/praia.jpg",
      "/photos/trilha.jpg",
    ]);
    expect(images[0].getAttribute("alt")).toBe("Pale sand and trees");
    expect(container.textContent).toContain(
      "Photo: Nome de Exemplo (Used with permission)",
    );
    expect(container.querySelector("a")).toBeNull();
    // Only the one in view loads at once, and a keyboard can reach the rest.
    expect(images.map((image) => image.getAttribute("loading"))).toEqual([
      "eager",
      "lazy",
    ]);
    expect(container.textContent).toContain("1 of 2");
    expect(container.querySelector('[tabindex="0"]')).not.toBeNull();
  });

  it("marks its photo button for an inside focus ring and for a mouse", async () => {
    // The sideways strip cuts off a ring drawn outside the button.
    const container = await photos([photo]);
    const button = container.querySelector(
      '[data-testid="place-photo-open-0"]',
    );
    expect(button?.getAttribute("data-ring")).toBe("inside");
    expect(button?.getAttribute("data-hover")).toBe("card");
  });

  it("gives the dark viewer rings that show on it", async () => {
    const container = await photos([photo]);
    const button = container.querySelector<HTMLElement>(
      '[data-testid="place-photo-open-0"]',
    );
    await act(async () => button!.click());
    const viewer = document.querySelector(
      '[data-testid="place-photo-lightbox"]',
    );
    expect(viewer?.getAttribute("data-ring")).toBe("bar");
    expect(viewer?.hasAttribute("data-animation-type")).toBe(true);
  });

  it("describes it in the guide's own language when there is no other", async () => {
    const container = await photos([photo], "de");
    expect(container.querySelector("img")?.getAttribute("alt")).toBe(
      "Areia clara e árvores",
    );
    expect(container.textContent).not.toContain("1 von 1");
  });

  it("links to where the photo comes from, when it has a page", async () => {
    const sourceUrl = "https://example.org/praia";
    const container = await photos([{ ...photo, sourceUrl }]);
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe(sourceUrl);
    expect(link?.textContent).toContain("Nome de Exemplo");
  });

  it("leaves no gap for a place without photos", async () => {
    expect((await photos([])).querySelector("img")).toBeNull();
    const none = await show(
      <PlacePhotos place={fixture} defaultLocale="pt-BR" />,
    );
    expect(none.textContent).toBe("");
  });

  it("shows optional localized caption distinct from alt with locale fallback", async () => {
    const container = await photos([captionedPhoto]);
    expect(container.querySelector("img")?.getAttribute("alt")).toBe(
      "Pale sand and trees",
    );
    expect(
      container.querySelector('[data-testid="place-photo-caption-0"]')
        ?.textContent,
    ).toBe("Sunset at low tide");

    const deContainer = await photos([captionedPhoto], "de");
    expect(
      deContainer.querySelector('[data-testid="place-photo-caption-0"]')
        ?.textContent,
    ).toBe("Pôr do sol na maré baixa");

    const firstOnly = {
      ...photo,
      caption: { fr: "Marée basse" },
    } as PlacePhoto;
    const frFallback = await photos([firstOnly], "de");
    expect(
      frFallback.querySelector('[data-testid="place-photo-caption-0"]')
        ?.textContent,
    ).toBe("Marée basse");

    const withoutCaption = await photos([photo]);
    expect(
      withoutCaption.querySelector('[data-testid="place-photo-caption-0"]'),
    ).toBeNull();
  });

  it("does not mount the lightbox or large image until a photo is opened", async () => {
    const container = await photos([captionedPhoto, secondPhoto]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(
      document.querySelector('[data-testid="place-photo-lightbox-image"]'),
    ).toBeNull();
    const trigger = container.querySelector<HTMLElement>(
      '[data-testid="place-photo-open-0"]',
    );
    expect(trigger).not.toBeNull();
    expect(trigger?.getAttribute("aria-label")).toContain(
      "Pale sand and trees",
    );
  });

  it("opens an accessible lightbox with controls, caption, credit, and source link", async () => {
    const container = await photos([captionedPhoto, secondPhoto]);
    const trigger = container.querySelector<HTMLElement>(
      '[data-testid="place-photo-open-0"]',
    )!;
    trigger.focus();
    act(() => trigger.click());

    const dialog = document.querySelector<HTMLElement>(
      '[data-testid="place-photo-lightbox"]',
    );
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("role")).toBe("dialog");
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(
      dialog
        ?.querySelector('[data-testid="place-photo-lightbox-image"]')
        ?.getAttribute("src"),
    ).toBe("/photos/praia.jpg");
    expect(
      dialog?.querySelector('[data-testid="place-photo-lightbox-caption"]')
        ?.textContent,
    ).toBe("Sunset at low tide");
    expect(dialog?.textContent).toContain("Nome de Exemplo");

    const closeBtn = dialog?.querySelector<HTMLElement>(
      '[data-testid="place-photo-close"]',
    );
    const prevBtn = dialog?.querySelector<HTMLElement>(
      '[data-testid="place-photo-prev"]',
    );
    const nextBtn = dialog?.querySelector<HTMLElement>(
      '[data-testid="place-photo-next"]',
    );
    expect(closeBtn).not.toBeNull();
    expect(prevBtn).not.toBeNull();
    expect(nextBtn).not.toBeNull();

    // Stepping to the second photo updates image, caption, and source link.
    act(() => nextBtn!.click());
    expect(
      dialog
        ?.querySelector('[data-testid="place-photo-lightbox-image"]')
        ?.getAttribute("src"),
    ).toBe("/photos/trilha.jpg");
    expect(
      dialog?.querySelector('[data-testid="place-photo-lightbox-caption"]')
        ?.textContent,
    ).toBe("Path to the beach");
    expect(dialog?.querySelector("a")?.getAttribute("href")).toBe(
      "https://example.org/trilha",
    );
    expect(dialog?.textContent).toContain("2 of 2");

    // Closing unmounts the lightbox image and returns focus to the trigger.
    act(() => closeBtn!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(
      document.querySelector('[data-testid="place-photo-lightbox-image"]'),
    ).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("supports keyboard stepping and Escape, and hides prev/next for a single photo", async () => {
    const single = await photos([captionedPhoto]);
    const singleTrigger = single.querySelector<HTMLElement>(
      '[data-testid="place-photo-open-0"]',
    )!;
    act(() => singleTrigger.click());
    expect(
      document.querySelector('[data-testid="place-photo-prev"]'),
    ).toBeNull();
    expect(
      document.querySelector('[data-testid="place-photo-next"]'),
    ).toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    mounted.pop()?.unmount();

    const pair = await photos([captionedPhoto, secondPhoto]);
    const pairTrigger = pair.querySelector<HTMLElement>(
      '[data-testid="place-photo-open-0"]',
    )!;
    pairTrigger.focus();
    act(() => pairTrigger.click());
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    });
    expect(
      document
        .querySelector('[data-testid="place-photo-lightbox-image"]')
        ?.getAttribute("src"),
    ).toBe("/photos/trilha.jpg");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    });
    expect(
      document
        .querySelector('[data-testid="place-photo-lightbox-image"]')
        ?.getAttribute("src"),
    ).toBe("/photos/praia.jpg");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(pairTrigger);
  });

  it("shows an honest localized offline note inside the lightbox only when offline", async () => {
    const onlineContainer = await photos([captionedPhoto], "en", false);
    act(() =>
      onlineContainer
        .querySelector<HTMLElement>('[data-testid="place-photo-open-0"]')!
        .click(),
    );
    expect(
      document.querySelector('[data-testid="place-photo-offline-note"]'),
    ).toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    mounted.pop()?.unmount();

    const offlineContainer = await photos([captionedPhoto], "en", true);
    act(() =>
      offlineContainer
        .querySelector<HTMLElement>('[data-testid="place-photo-open-0"]')!
        .click(),
    );
    const note = document.querySelector(
      '[data-testid="place-photo-offline-note"]',
    );
    expect(note).not.toBeNull();
    expect(note?.textContent).toMatch(/offline/i);
  });

  it("respects prefers-reduced-motion initially and on live change events", async () => {
    reducedMotionMatches = false;
    const container = await photos([captionedPhoto, secondPhoto]);
    const gallery = container.querySelector<HTMLElement>(
      '[data-testid="place-photos"]',
    )!;
    expect(gallery.getAttribute("data-reduced-motion")).toBe("false");

    act(() =>
      container
        .querySelector<HTMLElement>('[data-testid="place-photo-open-0"]')!
        .click(),
    );
    expect(
      document
        .querySelector('[data-testid="place-photo-lightbox"]')
        ?.getAttribute("data-animation-type"),
    ).toBe("fade");

    act(() => {
      setReducedMotion(true);
    });
    expect(gallery.getAttribute("data-reduced-motion")).toBe("true");
    expect(
      document
        .querySelector('[data-testid="place-photo-lightbox"]')
        ?.getAttribute("data-animation-type"),
    ).toBe("none");
  });
});
