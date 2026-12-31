// @vitest-environment happy-dom
import type { ApiResult } from "@guia-la/api-client";
import type { TideData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";
import { TidesScreen, WeatherCard } from "@guia-la/widgets-tides";
import { act } from "react";
import { Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import de from "../locales/de.json";
import en from "../locales/en.json";
import es from "../locales/es.json";
import fr from "../locales/fr.json";
import nl from "../locales/nl.json";
import ptBR from "../locales/pt-BR.json";
import { availableDay, providerFailed } from "./fixtures";

const t = (key: string, params?: Record<string, unknown>) =>
  params === undefined ? key : `${key}(${JSON.stringify(params)})`;

const textOf = (container: HTMLElement) =>
  (container.textContent ?? "") +
  " " +
  Array.from(container.querySelectorAll("[aria-label]"), (element) =>
    element.getAttribute("aria-label"),
  ).join(" ");

/** Resolves keys against the real English catalog. */
const english = (key: string) =>
  key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      en,
    ) as string;

/** What the host gives: the weather page's address, and a phone app's way to it. */
const onOpen = vi.fn();
const linked = { weather: { href: "/en/weather", onOpen } };

const linksOf = (container: HTMLElement) =>
  [...container.querySelectorAll("a")].map((a) => [
    a.textContent,
    a.getAttribute("href"),
  ]);

describe("weather card (issue #228)", () => {
  it("has a title and a link to the weather page, in translated strings", () => {
    const view = renderWithTheme(<WeatherCard t={t} {...linked} />);
    try {
      expect(
        view.container.querySelector('[role="heading"], h2')?.textContent,
      ).toBe("widgets.tides.weather.title");
      expect(linksOf(view.container)).toEqual([
        ["widgets.tides.weather.link", "/en/weather"],
      ]);
    } finally {
      view.unmount();
    }
  });

  it("opens the weather page from a phone app, where there are no anchors", () => {
    const os = Platform.OS;
    Platform.OS = "android";
    onOpen.mockClear();
    const view = renderWithTheme(<WeatherCard t={t} {...linked} />);
    try {
      expect(view.container.querySelectorAll("a")).toHaveLength(0);
      const link = view.container.querySelector('[role="link"]');
      expect(link).not.toBeNull();
      act(() => (link as HTMLElement).click());
      expect(onOpen).toHaveBeenCalledTimes(1);
    } finally {
      Platform.OS = os;
      view.unmount();
    }
  });

  it.each(Object.entries({ en, "pt-BR": ptBR, es, fr, nl, de }))(
    "has no words left in %s about a missing weather source",
    (_locale, catalog) => {
      expect(Object.keys(catalog.widgets.tides.weather).sort()).toEqual([
        "link",
        "title",
      ]);
    },
  );

  it("never shows a value: no number, temperature, wind or rain unit", () => {
    const view = renderWithTheme(<WeatherCard t={english} {...linked} />);
    try {
      const text = textOf(view.container);
      expect(text).not.toMatch(/\d/);
      expect(text).not.toMatch(/°|km\/h|mm|%|\bkt\b|m\/s/);
    } finally {
      view.unmount();
    }
  });

  describe("beside the tide screen", () => {
    // Inside the fixture day's validity, so the curve row really is a curve.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-01-14T15:00:00Z"));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      ["a tide curve", availableDay, 24],
      ["an unavailable tide day", providerFailed, 0],
    ])("shows once beside %s", async (_name, result, barCount) => {
      const load = async (): Promise<ApiResult<TideData>> => result;
      const view = renderWithTheme(
        <TidesScreen t={t} load={load} locale="en-US" {...linked} />,
      );
      try {
        await act(async () => {
          await Promise.resolve();
        });
        expect(
          view.container.querySelectorAll('[data-testid="tide-bar"]'),
        ).toHaveLength(barCount);
        expect(
          linksOf(view.container).filter(([, href]) => href === "/en/weather"),
        ).toEqual([["widgets.tides.weather.link", "/en/weather"]]);
        expect(
          textOf(view.container).split("widgets.tides.weather.title"),
        ).toHaveLength(2);
      } finally {
        view.unmount();
      }
    });

    it("leaves the card out when the host gives no weather page", async () => {
      const view = renderWithTheme(
        <TidesScreen t={t} load={async () => availableDay} locale="en-US" />,
      );
      try {
        await act(async () => {
          await Promise.resolve();
        });
        expect(textOf(view.container)).not.toContain("widgets.tides.weather");
      } finally {
        view.unmount();
      }
    });
  });

  it("is not part of the compose placeholder", () => {
    const view = renderWithTheme(<TidesScreen state="empty" t={t} />);
    try {
      expect(textOf(view.container)).not.toContain("widgets.tides.weather");
    } finally {
      view.unmount();
    }
  });
});
