// Invented API answers at a fixed time, for desktop-widgets.spec.ts.
import type {
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
  LocalServiceData,
  TideData,
  WeatherData,
} from "@guia-la/contracts";
import type { Page } from "@playwright/test";

/** Thursday 09:00 in Belem. */
const NOW = Date.parse("2027-01-14T12:00:00.000Z");
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
/** Belem is UTC-3 all year. */
const local = (ms: number) => iso(ms - 3 * HOUR);
const at = (date: string, time: string) =>
  new Date(`${date}T${time}:00-03:00`).toISOString();

const provenance = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.invalid/timetable",
  checked_at: "2027-01-10T12:00:00.000Z",
  license: "CC-BY-4.0",
};
const AB = {
  route_id: "r-0123456789abcdef",
  route_from: "Cotijuba",
  route_to: "Icoaraci",
};
const BA = {
  route_id: "r-fedcba9876543210",
  route_from: "Icoaraci",
  route_to: "Cotijuba",
};
const OPERATOR = "Synthetic River Line";
const TIMES = ["07:30", "10:30", "12:30", "15:00", "17:30"];
const DATES = [14, 15, 16, 17, 18, 19, 20].map((d) => `2027-01-${d}`);
const WEEKDAYS = ["thu", "fri", "sat", "sun", "mon", "tue", "wed"] as const;

const schedule = {
  schedule_id: "fx-boat-001",
  operator: OPERATOR,
  days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  departures: TIMES,
  valid_from: "2026-01-05",
  valid_until: "2027-12-31",
  validity: "current",
  exceptions: [],
  ...provenance,
} as const;

const boatsNext = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2027-01-14",
  departures: [AB, BA].map(({ route_from, route_to }) => ({
    route_from,
    route_to,
    operator: OPERATOR,
    ...provenance,
    schedule_id: "fx-boat-001",
    departs_at: at("2027-01-14", "10:30"),
    local_date: "2027-01-14",
    local_time: "10:30",
    day: "today",
  })),
  next_service_date: null,
} as unknown as BoatProvenanceData;

const boatSchedules = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2027-01-14",
  routes: [AB, BA].map((route) => ({ ...route, schedules: [schedule] })),
} as unknown as BoatScheduleListData;

const boatRoute = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2027-01-14",
  route: AB,
  schedules: [schedule],
  days: DATES.map((date, index) => ({
    local_date: date,
    weekday: WEEKDAYS[index],
    day: index === 0 ? "today" : index === 1 ? "tomorrow" : "later",
    exception: false,
    departures: TIMES.map((time) => ({
      schedule_id: "fx-boat-001",
      operator: OPERATOR,
      local_time: time,
      departs_at: at(date, time),
      departed: index === 0 && time < "09:00",
    })),
  })),
} as unknown as BoatRouteData;

const series = {
  fetched_at: "2027-01-10T12:00:00.000Z",
  valid_from: "2027-01-01T03:00:00.000Z",
  valid_until: "2027-01-31T02:59:59.000Z",
};

const tideTable = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2027-01-14",
  source: "fixture-table",
  station_id: "fixture-table-station",
  series,
  table: {
    station: "Fixture Point",
    publisher: "Synthetic tide office",
    url: "https://example.invalid/tide-tables",
    license: "CC0-1.0",
    license_url: "https://example.invalid/license",
  },
  points: (
    [
      ["02:10", 3.4, "high"],
      ["08:20", 0.55, "low"],
      ["14:35", 3.2, "high"],
      ["20:50", 0.6, "low"],
    ] as const
  ).map(([time, height, turn]) => ({
    at: at("2027-01-14", time),
    local_time: time,
    height_m: height,
    turn,
  })),
} as unknown as TideData;

export const tideCurve = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2027-01-14",
  source: "Synthetic fixture tide table",
  station_id: "fixture-cotijuba-01",
  series,
  points: Array.from({ length: 24 }, (_, hour) => ({
    at: at("2027-01-14", `${String(hour).padStart(2, "0")}:00`),
    local_time: `${String(hour).padStart(2, "0")}:00`,
    height_m:
      Math.round(
        (1.8 + 1.4 * Math.cos((2 * Math.PI * (hour - 2.3)) / 12.42)) * 100,
      ) / 100,
  })),
} as unknown as TideData;

const first = Math.floor(NOW / HOUR) * HOUR;
const forecast: WeatherData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: local(NOW).slice(0, 10),
  source: {
    name: "Synthetic weather",
    url: "https://example.invalid/weather",
    license: "CC0 1.0",
    license_url: "https://example.invalid/license",
  },
  fetched_at: iso(NOW),
  expires_at: iso(NOW + 3 * HOUR),
  hours: Array.from({ length: 25 }, (_, n) => ({
    at: iso(first + n * HOUR),
    local_time: local(first + n * HOUR).slice(11, 16),
    temp_c: 31 - (n % 8),
    feels_c: 36 - (n % 8),
    humidity: 74,
    wind_kmh: 14,
    wind_deg: 90,
    code: n < 3 ? 80 : 2,
    rain_chance: n < 3 ? 100 : 10,
    uv: 6,
    is_day: true,
  })),
  days: Array.from({ length: 6 }, (_, n) => {
    const date = local(NOW + n * 24 * HOUR).slice(0, 10);
    return {
      date,
      high_c: 32,
      low_c: 24,
      rain_chance: 70,
      code: 80,
      sunrise: `${date}T09:08:00.000Z`,
      sunset: `${date}T21:20:00.000Z`,
    };
  }),
};

const field = (value: string) => ({
  value,
  locale: "pt-BR" as const,
  fallback: false,
  machineTranslated: false,
});
const noForecast: WeatherData = {
  data_available: false,
  reason: "no_forecast",
  timezone: "America/Belem",
  local_date: local(NOW).slice(0, 10),
  last_good_fetch_at: null,
};

export const drivers: LocalServiceData[] = ["a", "b", "c", "d", "e"].map(
  (letter, index) => ({
    id: `fx-svc-${letter}`,
    slug: `condutor-${letter}`,
    category_id: "moto-taxi",
    name: field(`Condutor ${letter.toUpperCase()} (fictício)`),
    summary: field("Mototáxi fictício, para testes."),
    contact: { phone: "(00) 0000-0001", email: null },
    driver: {
      vehicle: index % 2 === 0 ? "moto" : "motorrete",
      whatsapp: index % 2 === 1,
      hours: {
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        from: "06:00",
        until: "20:00",
      },
      area: "Ilha toda",
      price_from: 10,
      payments: ["pix", "cash"],
    },
    source: "Synthetic Fixture Desk",
    source_url: "https://example.invalid/services",
    license: "CC0-1.0",
    checked_at: "2026-12-01T12:00:00.000Z",
  }),
);

export interface Answers {
  tides?: TideData;
  /** Every read but the server's time fails. */
  down?: boolean;
  drivers?: LocalServiceData[];
  /** The API has no forecast, as where its weather is switched off. */
  noForecast?: boolean;
}

/** Answer the whole API, at NOW. */
export async function serve(page: Page, answers: Answers = {}): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.context().route("**/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const reply = (data: unknown) =>
      route.fulfill({
        json: {
          data,
          meta: {
            destination: "cotijuba",
            locale: "pt-BR",
            fallback: false,
            generated_at: iso(NOW),
            source: "d1",
            valid_until: iso(NOW + HOUR),
            cache: "public-short",
          },
        },
      });
    if (path.endsWith("/meta/build")) {
      return reply({ commit: "e2e", builtAt: iso(NOW), migrationHash: "e2e" });
    }
    if (answers.down) return route.fulfill({ status: 500, body: "" });
    if (path.endsWith("/boats/next")) return reply(boatsNext);
    if (path.endsWith("/boats/schedules")) return reply(boatSchedules);
    const asked = [AB, BA].find((route) => path.endsWith(`/${route.route_id}`));
    if (asked && path.includes("/boats/routes/"))
      return reply({ ...boatRoute, route: asked });
    if (path.endsWith("/tides")) return reply(answers.tides ?? tideTable);
    if (path.endsWith("/weather"))
      return reply(answers.noForecast ? noForecast : forecast);
    if (path.endsWith("/services")) return reply(answers.drivers ?? drivers);
    return route.fulfill({ status: 404, body: "" });
  });
}
