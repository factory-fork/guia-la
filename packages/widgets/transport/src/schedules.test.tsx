// @vitest-environment happy-dom
// The schedule list and route detail (08-3b) render the server's timetable:
// weekdays, validity, exceptions and each listed day come from the payload,
// never from the device clock (legacy #64).
import { renderWithTheme } from "@guia-la/testing/render";
import { RouteDetail, RoutePicker } from "@guia-la/widgets-transport";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import fr from "../locales/fr.json";
import en from "../locales/en.json";
import de from "../locales/de.json";
import es from "../locales/es.json";
import nl from "../locales/nl.json";
import ptBR from "../locales/pt-BR.json";
import { catalogT } from "./catalog-t";
import {
  routeDetail,
  routeDetailExpired,
  sampleFares,
  scheduleList,
  scheduleListEmpty,
  scheduleListExpired,
} from "./samples";

let view: ReturnType<typeof renderWithTheme> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

describe("RoutePicker", () => {
  const show = (
    data: Parameters<typeof RoutePicker>[0]["data"],
    onSelect = vi.fn(),
  ) => {
    view = renderWithTheme(
      <RoutePicker
        data={data}
        t={catalogT(en)}
        locale="en"
        selected="r-0123456789abcdef"
        onSelect={onSelect}
      />,
    );
    return view.container.textContent ?? "";
  };
  const tabs = () => [
    ...view!.container.querySelectorAll<HTMLElement>('[role="tab"]'),
  ];

  it("names each route by where the boat leaves from, and marks the open one", () => {
    expect(show(scheduleList)).toContain("Timetables");
    expect(
      tabs().map((tab) => [tab.textContent, tab.getAttribute("aria-selected")]),
    ).toEqual([
      ["From Synthetic Pier A", "true"],
      ["From Synthetic Pier B", "false"],
    ]);
  });

  it("gives the whole name where two routes leave from one place", () => {
    if (!scheduleList.data_available) throw new Error("sample changed");
    const [first] = scheduleList.routes;
    show({
      ...scheduleList,
      routes: [
        first!,
        {
          ...first!,
          route_id: "r-aaaaaaaaaaaaaaaa",
          route_to: "Synthetic Pier C",
        },
      ],
    });
    expect(tabs().map((tab) => tab.textContent)).toEqual([
      "Synthetic Pier A → Synthetic Pier B",
      "Synthetic Pier A → Synthetic Pier C",
    ]);
  });

  it("opens a route by its id", () => {
    const open = vi.fn();
    show(scheduleList, open);
    act(() => tabs()[1]!.click());
    expect(open).toHaveBeenCalledWith("r-fedcba9876543210");
  });

  it("an empty destination is an honest empty state", () => {
    const s = show(scheduleListEmpty);
    expect(s).toContain("No timetables published yet");
    expect(tabs()).toHaveLength(0);
  });

  it("an expired timetable says when it ended", () => {
    const s = show(scheduleListExpired);
    expect(s).toContain("This timetable ended on Thu, Dec 31");
    expect(s).not.toMatch(/\d\d:\d\d/);
  });
});

describe("RouteDetail", () => {
  /** Monday 13:00 on the samples' pier: two boats have left, one is to come. */
  const NOW = Date.parse("2026-12-07T16:00:00Z");
  const show = (
    data: Parameters<typeof RouteDetail>[0]["data"],
    { catalog = en as unknown, locale = "en", now = NOW as number | null } = {},
  ) => {
    view = renderWithTheme(
      <RouteDetail
        data={data}
        t={catalogT(catalog)}
        locale={locale}
        now={now}
      />,
    );
    return view.container.textContent ?? "";
  };
  const press = (id: string) => {
    act(() =>
      view!.container
        .querySelector<HTMLElement>(`[data-testid="${id}"]`)!
        .click(),
    );
    return view!.container.textContent ?? "";
  };
  const rows = () =>
    [...view!.container.querySelectorAll('[role="listitem"]')].map(
      (row) => row.textContent,
    );

  it("fare review omits empty payment notes", () => {
    if (!routeDetail.data_available) throw new Error("fixture");
    expect(
      show({
        ...routeDetail,
        schedules: routeDetail.schedules.map((s) => ({ ...s, payments: [] })),
      }),
    ).not.toContain("Payment");
  });
  it("fare review lets the French catalog punctuate the payment sentence", () => {
    if (!routeDetail.data_available) throw new Error("fixture");
    expect(
      show(
        {
          ...routeDetail,
          schedules: routeDetail.schedules.map((s) => ({
            ...s,
            payments: ["cash"],
          })),
        },
        { catalog: fr, locale: "fr" },
      ),
    ).toMatch(/Paiement\s: Espèces/);
  });
  it("omits the tab without fares", () => {
    show(routeDetail);
    expect(view!.container.querySelectorAll('[role="tab"]')).toHaveLength(2);
  });
  it("names unconfirmed days beside the single known rate", () => {
    if (!routeDetail.data_available) throw new Error("fixture");
    const schedules = routeDetail.schedules.map((s) => ({
      ...s,
      fares: sampleFares,
    }));
    show({ ...routeDetail, schedules } as typeof routeDetail);
    const tabs = view!.container.querySelectorAll<HTMLElement>('[role="tab"]');
    expect(tabs[2]?.textContent).toBe("Fares");
    act(() => tabs[2]!.click());
    expect(view!.container.textContent).toContain("Weekdays · Unconfirmed");
    expect(view!.container.textContent).toContain("Saturday · R$");
  });
  // The weekday rate covers Monday to Friday, a listed holiday aside. It is
  // no working-days rate, so every catalog names the days themselves.
  it.each([
    ["pt-BR", ptBR, "Segunda a sexta"],
    ["nl", nl, "Maandag tot en met vrijdag"],
    ["fr", fr, "Du lundi au vendredi"],
    ["es", es, "De lunes a viernes"],
    ["de", de, "Montag bis Freitag"],
    ["en", en, "Weekdays"],
  ] as const)(
    "names the weekday rate by its days in %s",
    (locale, catalog, label) => {
      if (!routeDetail.data_available) throw new Error("fixture");
      const schedules = routeDetail.schedules.map((s) => ({
        ...s,
        fares: { ...sampleFares, rates: { weekday: 1234 } },
      }));
      show({ ...routeDetail, schedules } as typeof routeDetail, {
        catalog,
        locale,
      });
      const tabs =
        view!.container.querySelectorAll<HTMLElement>('[role="tab"]');
      act(() => tabs[2]!.click());
      expect(view!.container.textContent).toContain(label + " · ");
    },
  );
  it("omits the Fares tab when fares have expired by the server local date while keeping timetable times", () => {
    if (!routeDetail.data_available) throw new Error("fixture");
    const expired = {
      ...sampleFares,
      checkedAt: "2026-12-01",
      validUntil: "2026-12-06",
    };
    const s = show({
      ...routeDetail,
      local_date: "2026-12-07",
      schedules: routeDetail.schedules.map((item) => ({
        ...item,
        fares: expired,
      })),
    } as typeof routeDetail);
    expect(view!.container.querySelectorAll('[role="tab"]')).toHaveLength(2);
    expect(s).toContain("17:30");
    expect(s).not.toContain("R$");
  });
  it("hides expired fares when the server clock crosses validUntil midnight", () => {
    if (!routeDetail.data_available) throw new Error("fixture");
    const expiring = {
      ...sampleFares,
      checkedAt: "2026-12-01",
      validUntil: "2026-12-07",
    };
    const data = {
      ...routeDetail,
      local_date: "2026-12-07",
      schedules: routeDetail.schedules.map((item) => ({
        ...item,
        fares: expiring,
      })),
    } as typeof routeDetail;
    show(data, { now: Date.parse("2026-12-08T02:59:59Z") }); // 23:59:59 in Belem
    const tabs = view!.container.querySelectorAll<HTMLElement>('[role="tab"]');
    expect(tabs).toHaveLength(3);
    act(() => tabs[2]!.click());
    expect(view!.container.textContent).toContain("R$");
    view!.rerender(
      <RouteDetail
        data={data}
        t={catalogT(en)}
        locale="en"
        now={Date.parse("2026-12-08T03:00:00Z")} // 00:00:00 Dec 8 in Belem
      />,
    );
    expect(view!.container.querySelectorAll('[role="tab"]')).toHaveLength(2);
    expect(view!.container.textContent).toContain("Tomorrow, 07:30");
    expect(view!.container.textContent).not.toContain("R$");
  });
  it("passes only unexpired fares to FareTable when schedules mix expired and current quotes", () => {
    if (!routeDetail.data_available) throw new Error("fixture");
    const base = routeDetail.schedules[0]!;
    const data = {
      ...routeDetail,
      local_date: "2026-12-07",
      schedules: [
        {
          ...base,
          schedule_id: "fx-expired",
          operator: "Synthetic Expired Line",
          fares: {
            ...sampleFares,
            checkedAt: "2026-12-01",
            validUntil: "2026-12-06",
            rates: { saturday: 9999 },
          },
        },
        {
          ...base,
          schedule_id: "fx-current",
          operator: "Synthetic Current Line",
          fares: {
            ...sampleFares,
            checkedAt: "2026-12-01",
            validUntil: "2026-12-31",
            rates: { saturday: 1234 },
          },
        },
      ],
    } as typeof routeDetail;
    show(data);
    const tabs = view!.container.querySelectorAll<HTMLElement>('[role="tab"]');
    expect(tabs).toHaveLength(3);
    act(() => tabs[2]!.click());
    const panel =
      view!.container.querySelector('[role="tabpanel"]')!.textContent;
    expect(panel).toContain("Synthetic Current Line");
    expect(panel).toContain("12.34");
    expect(panel).not.toContain("Synthetic Expired Line");
    expect(panel).not.toContain("99.99");
  });
  it("opens on today: the boats to come, the first one with the time left", () => {
    const s = show(routeDetail);
    expect(s).toContain("Synthetic Pier A → Synthetic Pier B");
    expect(rows()).toEqual(["17:30in 4 h 30 min · last of the day"]);
    expect(s).toContain("Already left: 2");
  });

  it("goes by the API's own word while the time is unknown, and counts nothing", () => {
    const s = show(routeDetail, { now: null });
    expect(s).not.toMatch(/\bin \d|leaving now/);
    expect(s).toContain("17:30");
  });

  it("shows the boats that have left when asked, and hides them again", () => {
    show(routeDetail);
    press("gone");
    expect(rows()).toEqual([
      "07:30departed",
      "12:30departed",
      "17:30in 4 h 30 min · last of the day",
    ]);
    press("gone");
    expect(rows()).toHaveLength(1);
  });

  it("counts a boat that leaves while the page is open, and names the next day's first", () => {
    const s = show(routeDetail, { now: Date.parse("2026-12-07T20:31:00Z") });
    expect(s).toContain("Already left: 3");
    expect(rows()).toEqual([]);
    expect(s).toContain("No more boats today");
    expect(s).toContain("Tomorrow, 07:30");
  });

  it("lists the server's seven days in order under This week", () => {
    show(routeDetail);
    const s = press("tab-week");
    const order = ["Today", "Tomorrow", "Wed, Dec 9", "Sun, Dec 13"].map((x) =>
      s.lastIndexOf(x),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(view!.container.querySelectorAll("h3")).toHaveLength(7);
    const left = view!.container.querySelector(
      '[aria-label="07:30, departed"]',
    );
    expect(left?.textContent).toBe("07:30");
  });

  it("a day with no boats says so, and a changed day is flagged", () => {
    show(routeDetail);
    const s = press("tab-week");
    expect(s).toContain("No service");
    expect(s).toContain("Changed timetable");
  });

  it("names each boat's operator only where a day has two", () => {
    if (!routeDetail.data_available) throw new Error("sample changed");
    const [today, ...days] = routeDetail.days;
    const departures = today!.departures.map((d, i) =>
      i === 2 ? { ...d, operator: "Synthetic Ferry Co." } : d,
    );
    const s = show({
      ...routeDetail,
      days: [{ ...today!, departures }, ...days],
    });
    expect(s).toContain("17:30Synthetic Ferry Co. · in 4 h 30 min");
  });

  it("says whose boat has left, where a day has two operators", () => {
    if (!routeDetail.data_available) throw new Error("sample changed");
    const [today, ...days] = routeDetail.days;
    const departures = today!.departures.map((d, i) =>
      i === 2 ? { ...d, operator: "Synthetic Ferry Co." } : d,
    );
    show({ ...routeDetail, days: [{ ...today!, departures }, ...days] });
    press("tab-week");
    const [first] = departures;
    expect(
      view!.container
        .querySelector('[role="listitem"][aria-label]')
        ?.getAttribute("aria-label"),
    ).toBe(`${first!.local_time} ${first!.operator}, departed`);
  });

  it("names the day or the week as the part its tab shows", () => {
    show(routeDetail);
    const panel = view!.container.querySelector('[role="tabpanel"]')!;
    const tab = (id: string) =>
      view!.container.querySelector(`[data-testid="tab-${id}"]`)!;
    expect(panel.querySelector('[data-testid="today"]')).not.toBeNull();
    expect(panel.getAttribute("aria-labelledby")).toBe(tab("today").id);
    press("tab-week");
    expect(panel.getAttribute("aria-labelledby")).toBe(tab("week").id);
  });

  it("shows the schedules behind the times: days, validity, changes and source", () => {
    const s = show(routeDetail);
    expect(s).toContain("Operated by Synthetic River Line");
    expect(s).toContain("Mon, Tue, Wed, Thu, Fri · Until Thu, Dec 31");
    expect(s).toContain("Upcoming changes: 2");
    expect(s).toContain(
      "Source: Synthetic River Line timetable · checked Nov 1, 2026",
    );
  });

  it("gives the times of a schedule that starts after the week shown", () => {
    if (!scheduleList.data_available || !routeDetail.data_available) {
      throw new Error("the samples have a timetable");
    }
    const { schedules } = scheduleList.routes[0]!;
    expect(show({ ...routeDetail, schedules })).toContain(
      "Sat, Sun · Starts Fri, Jan 1 · 08:00",
    );
  });

  it("an expired route keeps its name and says when it ended", () => {
    const s = show(routeDetailExpired);
    expect(s).toContain("Synthetic Pier A → Synthetic Pier B");
    expect(s).toContain("This timetable ended on Thu, Dec 31");
    expect(s).not.toMatch(/\d\d:\d\d/);
  });

  it("speaks the visitor's locale", () => {
    const s = show(routeDetail, { catalog: de, locale: "de" });
    expect(s).toContain("Diese Woche");
    expect(s).toContain("Heute");
    expect(s).toContain("Schon abgefahren: 2");
  });
});
