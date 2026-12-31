// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ApiResult } from "@guia-la/api-client";
import type { TideData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";
import { defineWidget } from "@guia-la/widget-sdk";
import {
  __GUIA_WIDGET_TIDES__,
  TIDE_DEADLINE_MS,
  TidesScreen,
  type TideLoader,
  useTides,
  manifest,
} from "@guia-la/widgets-tides";
import { act } from "react";
import { Linking, Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  availableDay,
  FIXTURE_SOURCE,
  FIXTURE_STATION,
  networkFailure,
  noSeries,
  providerFailed,
  tableDay,
  tableDayWithNextDay,
} from "./fixtures";

const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];

const catalog = (locale: string) =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "..", "locales", `${locale}.json`),
      "utf8",
    ),
  ) as Record<string, unknown>;

const lookup = (tree: Record<string, unknown>, key: string): unknown =>
  key
    .split(".")
    .reduce<unknown>(
      (current, part) =>
        current && typeof current === "object"
          ? (current as Record<string, unknown>)[part]
          : undefined,
      tree,
    );

/** Echoes the key and its interpolated values, so assertions see both. */
const t = (key: string, params?: Record<string, unknown>) =>
  params === undefined
    ? key
    : `${key}(${Object.entries(params)
        .map(([name, value]) => `${name}=${String(value)}`)
        .join(";")})`;

const textOf = (container: HTMLElement) =>
  (container.textContent ?? "") +
  " " +
  Array.from(container.querySelectorAll("[aria-label]"), (element) =>
    element.getAttribute("aria-label"),
  ).join(" ");

const bars = (container: HTMLElement) =>
  container.querySelectorAll('[data-testid="tide-bar"]');

/** Every item of the table's list, the now line included, in order. */
const rows = (container: HTMLElement) => [
  ...container.querySelectorAll('[role="listitem"]'),
];

const nowLine = (container: HTMLElement) =>
  container.querySelector('[data-testid="tide-now"]');

/** Lets pending promises and the effects they trigger settle. */
const settle = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("tides widget consumer", () => {
  it("exports its sentinel", () => {
    expect(__GUIA_WIDGET_TIDES__).toBe(true);
  });

  it("exports a valid manifest for this widget", () => {
    expect(defineWidget(manifest).id).toBe("tides");
  });

  it("declares namespaced strings translated in all six locales", () => {
    expect(manifest.stringKeys.length).toBeGreaterThan(0);
    for (const key of manifest.stringKeys) {
      expect(key.startsWith("widgets.tides.")).toBe(true);
      for (const locale of LOCALES) {
        const value = lookup(catalog(locale), key);
        expect(value, `${locale}: ${key}`).toEqual(expect.any(String));
        expect((value as string).trim()).not.toBe("");
      }
    }
  });

  it("has the now line's words in all six locales", () => {
    for (const locale of LOCALES) {
      for (const key of ["nowRising", "nowFalling", "nowOnly"]) {
        const value = lookup(catalog(locale), `widgets.tides.next.${key}`);
        expect(value, `${locale}: ${key}`).toEqual(expect.any(String));
        expect((value as string).trim()).not.toBe("");
      }
    }
  });

  it("ships no catalog key the manifest does not declare", () => {
    const flatten = (tree: unknown, prefix = ""): string[] =>
      tree && typeof tree === "object"
        ? Object.entries(tree as Record<string, unknown>).flatMap(
            ([name, value]) =>
              flatten(value, prefix === "" ? name : `${prefix}.${name}`),
          )
        : [prefix];
    for (const locale of LOCALES) {
      expect(flatten(catalog(locale)).sort(), locale).toEqual(
        [...manifest.stringKeys].sort(),
      );
    }
  });

  it.each(["loading", "empty", "error", "offline"] as const)(
    "renders the %s placeholder state",
    (state) => {
      const view = renderWithTheme(<TidesScreen state={state} t={t} />);
      try {
        expect(textOf(view.container)).toContain(`widgets.tides.${state}`);
      } finally {
        view.unmount();
      }
    },
  );
});

describe("tides screen with data", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-14T15:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const render = (
    load: () => Promise<ApiResult<TideData>>,
    now?: number | null,
  ) =>
    renderWithTheme(<TidesScreen t={t} load={load} locale="en-US" now={now} />);

  it("shows a loading state, then the curve with source, station, checked-at and validity", async () => {
    let resolve: (value: ApiResult<TideData>) => void = () => undefined;
    const view = render(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    try {
      expect(textOf(view.container)).toContain("widgets.tides.loading");
      await act(async () => {
        resolve(availableDay);
        await Promise.resolve();
      });
      const text = textOf(view.container);
      expect(text).toContain(`source=${FIXTURE_SOURCE}`);
      expect(text).toContain(`station=${FIXTURE_STATION}`);
      expect(text).toContain("widgets.tides.checked(date=Jan 10, 2027");
      expect(text).toContain("widgets.tides.validUntil(date=Jan 15, 2027");
      expect(text).toContain("widgets.tides.curveHeading(date=Jan 14, 2027");
      expect(text).toContain("widgets.tides.high");
      expect(text).toContain("widgets.tides.low");
      expect(bars(view.container)).toHaveLength(24);
      expect(text).not.toContain("widgets.tides.unavailable");
      // axe aria-prohibited-attr: a label needs a role that permits one.
      for (const bar of bars(view.container)) {
        expect(bar.getAttribute("role")).toBe("img");
      }
      for (const labelled of view.container.querySelectorAll("[aria-label]")) {
        expect(labelled.getAttribute("role"), labelled.outerHTML).not.toBe(
          null,
        );
      }
    } finally {
      view.unmount();
    }
  });

  it("lists a published table as highs and lows with where they hold, and draws no bars", async () => {
    const view = render(async () => tableDay);
    try {
      await settle();
      const rows = [...view.container.querySelectorAll('[role="listitem"]')];
      expect(rows.map((row) => row.textContent)).toEqual([
        "02:10widgets.tides.highwidgets.tides.height(height=3.40)",
        "08:20widgets.tides.lowwidgets.tides.height(height=0.55)",
        "14:35widgets.tides.highwidgets.tides.height(height=3.20)",
        "20:50widgets.tides.lowwidgets.tides.height(height=0.60)",
      ]);
      expect(bars(view.container)).toHaveLength(0);
      const text = textOf(view.container);
      for (const part of [
        "widgets.tides.curveHeading(date=Jan 14, 2027",
        "widgets.tides.tableStation(station=Fixture Point)",
        "widgets.tides.tableDiffers",
        "widgets.tides.notForNavigation",
        // The day it was checked: no hour is known.
        "widgets.tides.checked(date=Jan 10, 2027)",
        "widgets.tides.validUntil(date=Jan 15, 2027",
      ]) {
        expect(text).toContain(part);
      }
      expect(text).not.toContain("widgets.tides.chartLabel");
    } finally {
      view.unmount();
    }
  });

  it("leads with the next tide, and says only what the table tells", async () => {
    // 12:00 at the table's station: the 14:35 high is next.
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      const band = view.container.querySelector('[data-testid="next-tide"]');
      expect(band?.textContent).toBe(
        "widgets.tides.next.rising14:35widgets.tides.tableStation(station=Fixture Point)widgets.tides.next.hours(hours=2;minutes=35), widgets.tides.height(height=3.20)",
      );
      const row = view.container.querySelector('[data-testid="next-tide-row"]');
      expect(row?.textContent).toContain("14:35");
    } finally {
      view.unmount();
    }
  });

  it("puts the now line before the first tide still ahead", async () => {
    // 00:30 in Belém, before the 02:10 high.
    vi.setSystemTime(new Date("2027-01-14T03:30:00Z"));
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      const items = rows(view.container);
      expect(items[0]?.getAttribute("data-testid")).toBe("tide-now");
      expect(items[0]?.textContent).toBe("00:30 widgets.tides.next.nowRising");
      expect(items[1]?.textContent).toContain("02:10");
    } finally {
      view.unmount();
    }
  });

  it("shows midnight as 00:00, not 24:00", async () => {
    // The start of the table's day, in Belém.
    vi.setSystemTime(new Date("2027-01-14T03:00:00Z"));
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      expect(nowLine(view.container)?.textContent).toBe(
        "00:00 widgets.tides.next.nowRising",
      );
    } finally {
      view.unmount();
    }
  });

  it("puts the now line between two tides, rising to the next high", async () => {
    // 12:00 in Belém: after the 08:20 low, before the 14:35 high.
    vi.setSystemTime(new Date("2027-01-14T15:00:00Z"));
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      const items = rows(view.container);
      expect(items[2]?.getAttribute("data-testid")).toBe("tide-now");
      expect(items[2]?.textContent).toBe("12:00 widgets.tides.next.nowRising");
      expect(items[3]?.textContent).toContain("14:35");
    } finally {
      view.unmount();
    }
  });

  it("says the water falls between a high and the next low", async () => {
    // 15:00 in Belém: after the 14:35 high, before the 20:50 low.
    vi.setSystemTime(new Date("2027-01-14T18:00:00Z"));
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      expect(nowLine(view.container)?.textContent).toBe(
        "15:00 widgets.tides.next.nowFalling",
      );
    } finally {
      view.unmount();
    }
  });

  it("after the last tide follows tomorrow's turn", async () => {
    // 22:00 in Belém, after the day's last low; tomorrow starts with a high.
    vi.setSystemTime(new Date("2027-01-15T01:00:00Z"));
    const view = render(async () => tableDayWithNextDay, Date.now());
    try {
      await settle();
      const items = rows(view.container);
      expect(items.at(-1)?.getAttribute("data-testid")).toBe("tide-now");
      expect(items.at(-1)?.textContent).toBe(
        "22:00 widgets.tides.next.nowRising",
      );
    } finally {
      view.unmount();
    }
  });

  it("after the last tide with nothing ahead follows the opposite of the last turn", async () => {
    // 22:00 after the last low: the water rises.
    vi.setSystemTime(new Date("2027-01-15T01:00:00Z"));
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      expect(nowLine(view.container)?.textContent).toBe(
        "22:00 widgets.tides.next.nowRising",
      );
    } finally {
      view.unmount();
    }
  });

  it("after a day that ends high with nothing ahead says the water falls", async () => {
    // The 14:35 high is made the day's last tide.
    const day = tableDay as Extract<ApiResult<TideData>, { ok: true }>;
    if (!day.data.data_available) throw new Error("fixture is available");
    const endsHigh = {
      ...day,
      data: { ...day.data, points: day.data.points.slice(0, 3) },
    } as ApiResult<TideData>;
    vi.setSystemTime(new Date("2027-01-15T01:00:00Z"));
    const view = render(async () => endsHigh, Date.now());
    try {
      await settle();
      expect(nowLine(view.container)?.textContent).toBe(
        "22:00 widgets.tides.next.nowFalling",
      );
    } finally {
      view.unmount();
    }
  });

  it("says only now when the table leaves out the tide between today and tomorrow", async () => {
    // The day ends low and tomorrow's first tide is a low too: a high that the
    // table doesn't have lies between them, so the direction isn't known.
    const lowTomorrow = {
      ...tableDayWithNextDay,
      data: {
        ...(tableDayWithNextDay as Extract<ApiResult<TideData>, { ok: true }>)
          .data,
        next_day_tide: {
          at: "2027-01-15T05:10:00.000Z",
          local_time: "02:10",
          height_m: 0.4,
          turn: "low",
        },
      },
    } as unknown as ApiResult<TideData>;
    vi.setSystemTime(new Date("2027-01-15T01:00:00Z"));
    const view = render(async () => lowTomorrow, Date.now());
    try {
      await settle();
      expect(nowLine(view.container)?.textContent).toBe(
        "22:00 widgets.tides.next.nowOnly",
      );
    } finally {
      view.unmount();
    }
  });

  it("says only now between two tides of the same turn", async () => {
    // The 08:20 low is left out: a high at 02:10, and the next one at 14:35.
    const day = tableDay as Extract<ApiResult<TideData>, { ok: true }>;
    if (!day.data.data_available) throw new Error("fixture is available");
    const gap = {
      ...day,
      data: {
        ...day.data,
        points: day.data.points.filter((p) => p.local_time !== "08:20"),
      },
    } as ApiResult<TideData>;
    vi.setSystemTime(new Date("2027-01-14T06:00:00Z"));
    const view = render(async () => gap, Date.now());
    try {
      await settle();
      expect(nowLine(view.container)?.textContent).toBe(
        "03:00 widgets.tides.next.nowOnly",
      );
    } finally {
      view.unmount();
    }
  });

  it("shows only now when the next turn is unknown", async () => {
    // 12:00: the 14:35 tide's turn is not known.
    const day = tableDay as Extract<ApiResult<TideData>, { ok: true }>;
    if (!day.data.data_available) throw new Error("fixture is available");
    const noTurn = {
      ...tableDay,
      data: {
        ...day.data,
        points: day.data.points.map((point) =>
          point.local_time === "14:35"
            ? {
                at: point.at,
                local_time: point.local_time,
                height_m: point.height_m,
              }
            : point,
        ),
      },
    } as unknown as ApiResult<TideData>;
    vi.setSystemTime(new Date("2027-01-14T15:00:00Z"));
    const view = render(async () => noTurn, Date.now());
    try {
      await settle();
      const line = nowLine(view.container);
      expect(line?.textContent).toBe("12:00 widgets.tides.next.nowOnly");
      expect(line?.textContent).not.toContain("nowRising");
      expect(line?.textContent).not.toContain("nowFalling");
    } finally {
      view.unmount();
    }
  });

  it("draws no now line in the table of another day", async () => {
    const day = tableDay as Extract<ApiResult<TideData>, { ok: true }>;
    // A clock that is a day behind, then one that is a day ahead, in Belém.
    for (const at of ["2027-01-14T02:59:00Z", "2027-01-15T03:00:00Z"]) {
      const view = render(
        async () =>
          ({
            ...day,
            meta: { ...day.meta, valid_until: "2027-01-16T03:00:00.000Z" },
          }) as ApiResult<TideData>,
        Date.parse(at),
      );
      try {
        await settle();
        expect(textOf(view.container)).toContain("14:35");
        expect(nowLine(view.container)).toBeNull();
      } finally {
        view.unmount();
      }
    }
  });

  it("draws no now line while the time is unknown", async () => {
    const view = render(async () => tableDay, null);
    try {
      await settle();
      expect(nowLine(view.container)).toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("at the exact minute of a tide puts the now line after it, with the following turn", async () => {
    // 14:35 in Belém, exactly the high: the water falls from here.
    vi.setSystemTime(new Date("2027-01-14T17:35:00Z"));
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      const items = rows(view.container);
      expect(items[2]?.textContent).toContain("14:35");
      expect(items[3]?.getAttribute("data-testid")).toBe("tide-now");
      expect(items[3]?.textContent).toBe("14:35 widgets.tides.next.nowFalling");
      expect(items[4]?.textContent).toContain("20:50");
    } finally {
      view.unmount();
    }
  });

  it("shows the now time in the destination's zone, not the phone's", async () => {
    // The phone's clock says 15:00 UTC; in Belém it is 12:00.
    vi.setSystemTime(new Date("2027-01-14T15:00:00Z"));
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      const text = nowLine(view.container)?.textContent ?? "";
      expect(text).toContain("12:00");
      expect(text).not.toContain("15:00");
    } finally {
      view.unmount();
    }
  });

  it("moves the now line as now changes", async () => {
    // 12:00 in Belém, then 15:00: the line passes the 14:35 high.
    vi.setSystemTime(new Date("2027-01-14T15:00:00Z"));
    const load = async (): Promise<ApiResult<TideData>> => tableDay;
    const view = render(load, Date.now());
    try {
      await settle();
      expect(nowLine(view.container)?.textContent).toBe(
        "12:00 widgets.tides.next.nowRising",
      );
      const later = Date.parse("2027-01-14T18:00:00Z");
      view.rerender(
        <TidesScreen t={t} load={load} locale="en-US" now={later} />,
      );
      const items = rows(view.container);
      const index = items.findIndex(
        (item) => item.getAttribute("data-testid") === "tide-now",
      );
      expect(items[index]?.textContent).toBe(
        "15:00 widgets.tides.next.nowFalling",
      );
      expect(items[index - 1]?.textContent).toContain("14:35");
    } finally {
      view.unmount();
    }
  });

  it("after the day's last tide says when it was, with no next one", async () => {
    vi.setSystemTime(new Date("2027-01-15T01:00:00Z"));
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      const text = textOf(view.container);
      expect(text).toContain("widgets.tides.next.lastTide(time=20:50)");
      expect(text).not.toContain("widgets.tides.next.falling");
      expect(
        view.container.querySelector('[data-testid="next-tide-row"]'),
      ).toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("after the day's last tide counts down to tomorrow's first tide", async () => {
    vi.setSystemTime(new Date("2027-01-15T01:00:00Z"));
    const view = render(async () => tableDayWithNextDay, Date.now());
    try {
      await settle();
      const band = view.container.querySelector('[data-testid="next-tide"]');
      expect(band?.textContent).toBe(
        "widgets.tides.next.tomorrow02:10widgets.tides.tableStation(station=Fixture Point)widgets.tides.high, widgets.tides.next.hours(hours=4;minutes=10), widgets.tides.height(height=3.40)",
      );
      expect(textOf(view.container)).not.toContain(
        "widgets.tides.next.lastTide",
      );
    } finally {
      view.unmount();
    }
  });

  it("leaves tomorrow's countdown line unchanged when its turn is null", async () => {
    vi.setSystemTime(new Date("2027-01-15T01:00:00Z"));
    const noTurn = {
      ...tableDayWithNextDay,
      data: {
        ...(tableDayWithNextDay as Extract<ApiResult<TideData>, { ok: true }>)
          .data,
        next_day_tide: {
          at: "2027-01-15T05:10:00.000Z",
          local_time: "02:10",
          height_m: 3.4,
        },
      },
    } as unknown as ApiResult<TideData>;
    const view = render(async () => noTurn, Date.now());
    try {
      await settle();
      const band = view.container.querySelector('[data-testid="next-tide"]');
      expect(band?.textContent).toBe(
        "widgets.tides.next.tomorrow02:10widgets.tides.tableStation(station=Fixture Point)widgets.tides.next.hours(hours=4;minutes=10), widgets.tides.height(height=3.40)",
      );
    } finally {
      view.unmount();
    }
  });

  it("marks no tide as next while the time is unknown", async () => {
    const view = render(async () => tableDay, null);
    try {
      await settle();
      expect(textOf(view.container)).toContain("14:35");
      expect(
        view.container.querySelector('[data-testid^="next-tide"]'),
      ).toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("ends the table by the host's time, whatever the phone's clock says", async () => {
    const server = Date.now();
    vi.setSystemTime(server + 5 * 24 * 3_600_000);
    const view = render(async () => tableDay, server);
    try {
      await settle();
      expect(textOf(view.container)).toContain("14:35");
    } finally {
      view.unmount();
    }
  });

  it("ends the table on time between two ticks of the host's clock", async () => {
    const view = render(async () => tableDay, Date.now());
    try {
      await settle();
      expect(textOf(view.container)).toContain("14:35");
      const left = Date.parse("2027-01-15T03:00:00Z") - Date.now();
      await act(async () => vi.advanceTimersByTime(left + 1));
      expect(textOf(view.container)).not.toContain("14:35");
    } finally {
      view.unmount();
    }
  });

  it("counts the wait for the answer too, when the table is about to end", async () => {
    vi.setSystemTime(new Date("2027-01-15T02:59:54Z"));
    let answer!: (value: ApiResult<TideData>) => void;
    const view = render(
      () => new Promise((resolve) => (answer = resolve)),
      Date.now(),
    );
    try {
      await act(async () => vi.advanceTimersByTime(4_000));
      answer(tableDay);
      await settle();
      expect(textOf(view.container)).toContain("14:35");
      await act(async () => vi.advanceTimersByTime(2_001));
      expect(textOf(view.container)).not.toContain("14:35");
    } finally {
      view.unmount();
    }
  });

  it("puts the host's top in place of its own title", async () => {
    const view = renderWithTheme(
      <TidesScreen
        t={t}
        load={async () => tableDay}
        header={<h1>From the host</h1>}
      />,
    );
    try {
      await settle();
      const titles = [...view.container.querySelectorAll("h1")];
      expect(titles.map((h) => h.textContent)).toEqual(["From the host"]);
    } finally {
      view.unmount();
    }
  });

  it("links a table's credit to the table and to its license", async () => {
    const view = render(async () => tableDay);
    try {
      await settle();
      const links = [...view.container.querySelectorAll("a")];
      expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual(
        [
          [
            "widgets.tides.tableSource(publisher=Synthetic tide office (not real data))",
            "https://example.invalid/tide-tables",
          ],
          [
            "widgets.tides.tableLicense(license=CC0-1.0)",
            "https://example.invalid/license",
          ],
        ],
      );
      expect(links[0]?.getAttribute("rel")).toContain("noopener");
    } finally {
      view.unmount();
    }
  });

  it("opens a table's credit from a phone app, where there are no anchors", async () => {
    const os = Platform.OS;
    const open = vi
      .spyOn(Linking, "openURL")
      .mockRejectedValue(new Error("no"));
    Platform.OS = "android";
    const view = render(async () => tableDay);
    try {
      await settle();
      expect(view.container.querySelectorAll("a")).toHaveLength(0);
      const link = view.container.querySelector('[role="link"]');
      act(() => (link as HTMLElement).click());
      expect(open).toHaveBeenCalledWith("https://example.invalid/tide-tables");
    } finally {
      Platform.OS = os;
      open.mockRestore();
      view.unmount();
    }
  });

  it("takes a table down at local midnight while the screen stays open", async () => {
    vi.setSystemTime(new Date("2027-01-15T02:59:00Z"));
    const view = render(async () => tableDay);
    try {
      await settle();
      expect(textOf(view.container)).toContain("Fixture Point");
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      const text = textOf(view.container);
      expect(text).toContain("widgets.tides.unavailable.expired");
      expect(text).not.toContain("Fixture Point");
    } finally {
      view.unmount();
    }
  });

  it("drops tomorrow's tide band at midnight, when the host's time passes the table's day", async () => {
    // 23:59 in Belém: the day's tides are gone and only tomorrow's remains.
    vi.setSystemTime(new Date("2027-01-15T02:59:00Z"));
    const load = async (): Promise<ApiResult<TideData>> => tableDayWithNextDay;
    const view = render(load, Date.now());
    try {
      await settle();
      const band = view.container.querySelector('[data-testid="next-tide"]');
      expect(band?.textContent).toContain("widgets.tides.next.tomorrow");
      // Midnight, as the host reports it: the answer's day is over.
      const midnight = Date.parse("2027-01-15T03:00:00Z");
      vi.setSystemTime(new Date(midnight));
      view.rerender(
        <TidesScreen t={t} load={load} locale="en-US" now={midnight} />,
      );
      const text = textOf(view.container);
      expect(
        view.container.querySelector('[data-testid="next-tide"]'),
      ).toBeNull();
      expect(text).not.toContain("widgets.tides.next.tomorrow");
      expect(text).toContain("widgets.tides.unavailable.expired");
    } finally {
      view.unmount();
    }
  });

  it("replaces the curve with unavailable-after once the answer expires while open (legacy #62)", async () => {
    vi.setSystemTime(new Date("2027-01-15T02:59:00Z"));
    const view = render(async () => availableDay);
    try {
      await settle();
      expect(bars(view.container)).toHaveLength(24);
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      const text = textOf(view.container);
      expect(text).toContain(
        "widgets.tides.unavailable.expired(date=Jan 15, 2027, 12:00",
      );
      expect(bars(view.container)).toHaveLength(0);
      expect(text).not.toContain("widgets.tides.high");
    } finally {
      view.unmount();
    }
  });

  it("names a failed fetch of the station and its last good update, with no values", async () => {
    const view = render(async () => providerFailed);
    try {
      await settle();
      const text = textOf(view.container);
      expect(text).toContain("widgets.tides.unavailable.provider_failed");
      expect(text).toContain("widgets.tides.lastGood(date=Jan 10, 2027");
      expect(text).toContain("widgets.tides.noFallback");
      expect(bars(view.container)).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });

  it("omits the last good line when there never was one", async () => {
    const view = render(async () => noSeries);
    try {
      await settle();
      const text = textOf(view.container);
      expect(text).toContain("widgets.tides.unavailable.no_series");
      expect(text).not.toContain("widgets.tides.lastGood");
    } finally {
      view.unmount();
    }
  });

  it("settles a hung request into an error with retry by the deadline, then recovers", async () => {
    const load = vi
      .fn<() => Promise<ApiResult<TideData>>>()
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockImplementationOnce(async () => availableDay);
    const view = render(load);
    try {
      await act(async () => {
        vi.advanceTimersByTime(TIDE_DEADLINE_MS - 1);
      });
      expect(textOf(view.container)).toContain("widgets.tides.loading");
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(textOf(view.container)).toContain("widgets.tides.error");
      const retry = view.container.querySelector('[role="button"]');
      expect(retry?.textContent).toContain("widgets.tides.retry");
      act(() => {
        (retry as HTMLElement).click();
      });
      await settle();
      expect(textOf(view.container)).toContain(`source=${FIXTURE_SOURCE}`);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      view.unmount();
    }
  });

  it.each([
    ["an unreachable API", async () => networkFailure],
    [
      "a rejected request",
      async (): Promise<ApiResult<TideData>> => {
        throw new Error("boom");
      },
    ],
  ])("shows the error with retry for %s", async (_name, load) => {
    const view = render(load);
    try {
      await settle();
      expect(textOf(view.container)).toContain("widgets.tides.error");
      expect(textOf(view.container)).toContain("widgets.tides.retry");
    } finally {
      view.unmount();
    }
  });

  it("restarts the read when the loader changes and drops the previous one's answer", async () => {
    let firstResolve: (value: ApiResult<TideData>) => void = () => undefined;
    const first = () =>
      new Promise<ApiResult<TideData>>((done) => {
        firstResolve = done;
      });
    const second = vi.fn(async (): Promise<ApiResult<TideData>> => noSeries);
    const view = renderWithTheme(
      <TidesScreen t={t} load={first} locale="en-US" />,
    );
    try {
      view.rerender(<TidesScreen t={t} load={second} locale="en-US" />);
      await settle();
      expect(second).toHaveBeenCalledTimes(1);
      expect(textOf(view.container)).toContain(
        "widgets.tides.unavailable.no_series",
      );
      await act(async () => {
        firstResolve(availableDay);
        await Promise.resolve();
      });
      expect(textOf(view.container)).not.toContain(FIXTURE_SOURCE);
    } finally {
      view.unmount();
    }
  });

  it("draws at most 48 bars for a day sampled every 10 minutes, so the chart fits a narrow card", async () => {
    if (!availableDay.ok || !availableDay.data.data_available)
      throw new Error("fixture is an available day");
    const dense: ApiResult<TideData> = {
      ...availableDay,
      data: {
        ...availableDay.data,
        points: Array.from({ length: 144 }, (_, i) => {
          const hour = Math.floor(i / 6);
          const minute = (i % 6) * 10;
          const at = new Date(Date.UTC(2027, 0, 14, hour + 3, minute));
          return {
            at: at.toISOString(),
            local_time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
            height_m:
              Math.round(
                (1.8 + 1.4 * Math.cos((2 * Math.PI * (i / 6 - 2.3)) / 12.42)) *
                  100,
              ) / 100,
          };
        }),
      },
    };
    const view = render(async () => dense);
    try {
      await settle();
      const drawn = bars(view.container);
      expect(drawn.length).toBeGreaterThan(0);
      expect(drawn.length).toBeLessThanOrEqual(48);
      expect(drawn[0]?.getAttribute("aria-label")).toContain("time=00:00");
    } finally {
      view.unmount();
    }
  });

  it("never renders the previous loader's curve after the loader changes", async () => {
    const seen: string[] = [];
    function Probe({ load }: { load: TideLoader }) {
      const { view } = useTides(load);
      seen.push(view.kind === "curve" ? view.source : view.kind);
      return null;
    }
    const first = async (): Promise<ApiResult<TideData>> => availableDay;
    const second = () => new Promise<ApiResult<TideData>>(() => undefined);
    const view = renderWithTheme(<Probe load={first} />);
    try {
      await settle();
      expect(seen.at(-1)).toBe(FIXTURE_SOURCE);
      seen.length = 0;
      view.rerender(<Probe load={second} />);
      await settle();
      expect(seen.length).toBeGreaterThan(0);
      expect(seen).not.toContain(FIXTURE_SOURCE);
    } finally {
      view.unmount();
    }
  });

  it("ignores a late answer from a request the deadline already gave up on", async () => {
    let lateResolve: (value: ApiResult<TideData>) => void = () => undefined;
    const view = render(
      () =>
        new Promise((done) => {
          lateResolve = done;
        }),
    );
    try {
      await act(async () => {
        vi.advanceTimersByTime(TIDE_DEADLINE_MS);
      });
      await act(async () => {
        lateResolve(availableDay);
        await Promise.resolve();
      });
      expect(textOf(view.container)).toContain("widgets.tides.error");
      expect(textOf(view.container)).not.toContain(FIXTURE_SOURCE);
    } finally {
      view.unmount();
    }
  });
});
