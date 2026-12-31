import { describe, expect, it } from "vitest";

import { UI_LOCALES, type Locale } from "@guia-la/core";

import { nextRain, rainText, type WeatherHour } from "@/lib/weather";

import { LOCALES, catalogs, createT, getI18n } from "./index.js";

describe("i18n catalogs (D-14)", () => {
  it("ships all six locales", () => {
    expect([...LOCALES]).toEqual(["en", "pt-BR", "es", "fr", "nl", "de"]);
  });

  it("uses the core UI locale tuple and ships exactly its catalogs", () => {
    expect(LOCALES).toBe(UI_LOCALES);
    expect(Object.keys(catalogs).sort()).toEqual([...UI_LOCALES].sort());
  });

  it("translates a shared key in every locale", () => {
    for (const locale of LOCALES) {
      const t = createT(locale);
      expect(t("common.retry", { defaultValue: "" })).not.toBe("");
      expect(t("places.listTitle", { destination: "Cotijuba" })).toContain(
        "Cotijuba",
      );
    }
  });

  it("pluralizes counts per locale (one vs other)", () => {
    expect(createT("en")("places.count", { count: 1 })).toBe("1 place");
    expect(createT("en")("places.count", { count: 7 })).toBe("7 places");
    expect(createT("pt-BR")("places.count", { count: 1 })).toBe("1 lugar");
    expect(createT("de")("places.count", { count: 7 })).toBe("7 Orte");
  });

  // PR #14 review round C: the fallback marker used to interpolate the raw
  // BCP-47 code ("Original wird angezeigt (pt-BR)"). It must show the
  // localized language name from the locales.* keys instead, so every reader
  // locale sees "(Português)" for pt-BR content.
  it("marks fallback content with the localized language name, not the raw code", () => {
    for (const locale of LOCALES) {
      const marker = createT(locale)("common.showingOriginal", {
        locale: "pt-BR",
      });
      expect(marker).toContain("Português");
      expect(marker).not.toContain("pt-BR");
    }
    expect(createT("en")("common.showingOriginal", { locale: "de" })).toContain(
      "Deutsch",
    );
  });

  it("marks machine-translated content", () => {
    expect(createT("nl")("common.machineTranslated")).not.toBe("");
  });
});

describe("getI18n instances", () => {
  it("returns a cached instance initialized for the locale", () => {
    const a = getI18n("es" as Locale);
    const b = getI18n("es" as Locale);
    expect(a).toBe(b);
    expect(a.language).toBe("es");
  });

  it("covers every locale with a catalog object", () => {
    for (const locale of LOCALES) {
      expect(typeof catalogs[locale]).toBe("object");
    }
  });
});

/**
 * Failure class served: a sentence that claims more than a forecast holds
 * (issue #228), in a language the reviewer may not read.
 */
describe("the weather's words", () => {
  /** Every sentence on the next rain. */
  const RAIN_LINES = [
    "rain.now",
    "rain.nowOpen",
    "rain.later",
    "rain.laterOpen",
    "rain.tomorrow",
    "rain.tomorrowOpen",
    "rain.none",
    "rain.noneUntil",
  ];
  const KEYS = [
    "title",
    "cardTitle",
    "see",
    "now",
    "hour",
    "highLow",
    "feelsLike",
    "humidity",
    "sun",
    "wind",
    "windSpeed",
    "sunrise",
    "sunset",
    "nextHours",
    "nextDays",
    ...["clear", "partly_cloudy", "cloudy", "fog", "rain", "thunder"].map(
      (name) => `conditions.${name}`,
    ),
    ...["n", "ne", "e", "se", "s", "sw", "w", "nw"].map(
      (name) => `windFrom.${name}`,
    ),
    ...["low", "moderate", "high", "very_high", "extreme"].map(
      (name) => `uv.${name}`,
    ),
    "uvNote",
    ...RAIN_LINES,
    "tomorrow",
    "rain.chance",
    "source",
    "license",
    "area",
    "updatedAt",
    "rounded",
    "loading",
    "unavailable",
    "retry",
  ];
  /** The catalog's own words: `t` would hide a gap behind the English ones. */
  const words = (locale: Locale) => {
    const flat = new Map<string, string>();
    const walk = (value: unknown, path: string) => {
      if (typeof value === "string") flat.set(path, value);
      else
        for (const [key, inner] of Object.entries(value ?? {}))
          walk(inner, path ? `${path}.${key}` : key);
    };
    walk((catalogs[locale] as { weather?: unknown }).weather, "");
    return flat;
  };

  /** How each language speaks of rain, hedges it, and calls it likely. */
  const RAIN: Record<Locale, { rain: RegExp; hedge: RegExp; likely: RegExp }> =
    {
      en: {
        rain: /rain|storm|shower/i,
        hedge: /likely|chance|possible|may/i,
        likely: /likely/i,
      },
      "pt-BR": {
        rain: /chuv|chov|trovo|tempestade/i,
        hedge: /prováve|chance|possíve|pode/i,
        likely: /prováve/i,
      },
      es: {
        rain: /lluvi|llov|lluev|torment/i,
        hedge: /probab|posib|puede/i,
        likely: /probable/i,
      },
      fr: {
        rain: /pluie|pleu|orage|averse/i,
        hedge: /probab|possib|risque|peut/i,
        likely: /probable/i,
      },
      nl: {
        rain: /regen|onweer|\bbui(en)?\b/i,
        hedge: /kans|waarschijnlijk|mogelijk/i,
        likely: /waarschijnlijk/i,
      },
      de: {
        rain: /regen|gewitter|schauer/i,
        hedge: /wahrscheinlich|möglich|risiko/i,
        likely: /wahrscheinlich(?!keit)/i,
      },
    };
  /** Safe, excellent, good, perfect, and the beach itself. */
  const PRAISE: Record<Locale, RegExp> = {
    en: /\bsafe|excellent|\bgood\b|great|perfect|ideal|beach/i,
    "pt-BR":
      /segur|excelente|\bbo[am]\b|ótim|perfeit|idea[il]|praia|abafad|normal/i,
    es: /segur|excelente|\bbuen|perfect|ideal|playa/i,
    fr: /sûr|sécurité|sans danger|excellent|\bbon|parfait|idéal|plage/i,
    nl: /veilig|uitstekend|\bgoed|perfect|ideaal|strand/i,
    de: /sicher|ausgezeichnet|hervorragend|\bgut|perfekt|ideal|strand/i,
  };
  const PROTECTION: Record<Locale, RegExp> = {
    en: /sunscreen|protect|shade/i,
    "pt-BR": /protetor|prote[gj]|proteção|sombra/i,
    es: /protector|prote[gj]|protección|sombra/i,
    fr: /crème solaire|protég|protection|ombre/i,
    nl: /zonnebrand|bescherm|schaduw/i,
    de: /sonnenschutz|sonnencreme|schütz|schatten/i,
  };

  it.each(LOCALES)("are all there in %s", (locale) => {
    const flat = words(locale);
    expect(KEYS.filter((key) => !flat.get(key)?.trim())).toEqual([]);
  });

  it("are translated, not copied from English", () => {
    for (const key of ["title", "conditions.fog", "rain.later", "unavailable"])
      expect(
        new Set(LOCALES.map((locale) => words(locale).get(key))).size,
        key,
      ).toBe(LOCALES.length);
  });

  it.each(LOCALES)("never praise the weather or a beach in %s", (locale) => {
    const flat = words(locale);
    expect(flat.size).toBeGreaterThan(0);
    expect(
      [...flat.values()].filter((text) => PRAISE[locale].test(text)),
    ).toEqual([]);
  });

  it.each(LOCALES)("never make rain certain in %s", (locale) => {
    const flat = words(locale);
    const { rain, hedge, likely } = RAIN[locale];
    for (const key of ["conditions.rain", ...RAIN_LINES])
      expect(flat.get(key), key).toMatch(rain);
    expect(
      [...flat.values()].filter((text) => rain.test(text) && !hedge.test(text)),
    ).toEqual([]);
    for (const key of RAIN_LINES)
      if (!key.startsWith("rain.none"))
        expect(flat.get(key), key).toMatch(likely);
    // The code alone may come with a chance below 50%.
    expect(flat.get("conditions.rain")).not.toMatch(likely);
    expect(flat.get("conditions.thunder")).not.toMatch(likely);
  });

  it.each(LOCALES)(
    "only speak of sun protection for the UV in %s",
    (locale) => {
      expect(words(locale).get("uvNote")).toMatch(PROTECTION[locale]);
    },
  );

  const HOURS: Record<Locale, [from: string, to: string, midnight: string]> = {
    en: ["16:00", "18:00", "0:00"],
    "pt-BR": ["16h", "18h", "0h"],
    es: ["16:00", "18:00", "0:00"],
    fr: ["16 h", "18 h", "0 h"],
    nl: ["16:00", "18:00", "0:00"],
    de: ["16 Uhr", "18 Uhr", "0 Uhr"],
  };
  const TOMORROW: Record<Locale, RegExp> = {
    en: /tomorrow/i,
    "pt-BR": /amanhã/i,
    es: /mañana|siguiente/i,
    fr: /demain/i,
    nl: /morgen/i,
    de: /morgen/i,
  };
  const ZONE = "America/Belem";
  const FROM = Date.parse("2026-12-27T19:00:00Z");
  const TO = Date.parse("2026-12-27T21:00:00Z");
  const MIDNIGHT = Date.parse("2026-12-28T03:00:00Z");
  /** French may put a space that doesn't break before the h. */
  const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

  /** The sentence at `now`, a time by the island's clock. */
  const say = (locale: Locale, rain: object, now = "2026-12-27T14:10") => {
    // The cast let these lines be committed before the fourth parameter was.
    const args = [rain, ZONE, createT(locale), Date.parse(`${now}:00-03:00`)];
    return plain(rainText(...(args as unknown as Parameters<typeof rainText>)));
  };

  it.each(LOCALES)(
    "give the rain's hours by the island's 24 h in %s",
    (locale) => {
      const t = createT(locale);
      const [from, to, midnight] = HOURS[locale];
      const later = say(locale, {
        kind: "later",
        from: FROM,
        to: TO,
        chance: 70,
      });
      // German may say "16 bis 18 Uhr".
      expect(later).toContain(locale === "de" ? "16" : from);
      expect(later).toContain(to);
      // Midnight ends today: nobody calls it tomorrow.
      const now = say(locale, { kind: "now", until: MIDNIGHT, chance: 70 });
      expect(now).toContain(midnight);
      expect(now).not.toMatch(TOMORROW[locale]);
      expect(say(locale, { kind: "none", until: null, chance: 40 })).toBe(
        words(locale).get("rain.none"),
      );
      expect(plain(t("weather.hour", { hour: 16 }))).toBe(from);
      expect(t("weather.rain.chance", { chance: 70 })).toContain("70");
    },
  );

  it("say it in Portuguese as the owner's brief does", () => {
    const t = createT("pt-BR");
    expect(
      say("pt-BR", { kind: "later", from: FROM, to: TO, chance: 70 }),
    ).toBe("Chuva provável das 16h às 18h");
    expect(t("weather.rain.chance", { chance: 70 })).toBe("chance de até 70%");
  });

  /** From the hours themselves, as both pages do it. */
  const sayFor = (
    locale: Locale,
    now: string,
    chances: (hour: number) => number,
    count = 25,
  ) => {
    const at = Date.parse(`${now}:00-03:00`);
    const start = at - (at % 3_600_000);
    const hours = Array.from(
      { length: count },
      (_, i) =>
        ({
          at: new Date(start + i * 3_600_000).toISOString(),
          rain_chance: chances(i),
        }) as WeatherHour,
    );
    return say(locale, nextRain(hours, at)!, now);
  };

  it.each<[Locale, string, string, string]>([
    [
      "en",
      "Rain likely tomorrow from 14:00 to 17:00",
      "Rain likely from 22:00 to 2:00 tomorrow",
      "Rain is not likely before 13:00 tomorrow",
    ],
    [
      "pt-BR",
      "Chuva provável amanhã, das 14h às 17h",
      "Chuva provável das 22h às 2h de amanhã",
      "Não é provável que chova antes das 13h de amanhã",
    ],
    [
      "es",
      "Lluvia probable mañana de 14:00 a 17:00",
      "Lluvia probable de 22:00 a 2:00 del día siguiente",
      "No es probable que llueva antes de las 13:00 del día siguiente",
    ],
    [
      "fr",
      "Pluie probable demain de 14 h à 17 h",
      "Pluie probable de 22 h à 2 h demain",
      "La pluie n’est pas probable avant 13 h demain",
    ],
    [
      "nl",
      "Morgen waarschijnlijk regen van 14:00 tot 17:00",
      "Waarschijnlijk regen van 22:00 tot morgen 2:00",
      "Regen is niet waarschijnlijk vóór morgen 13:00",
    ],
    [
      "de",
      "Regen wahrscheinlich morgen von 14 Uhr bis 17 Uhr",
      "Regen wahrscheinlich von 22 Uhr bis morgen 2 Uhr",
      "Regen ist nicht wahrscheinlich vor morgen 13 Uhr",
    ],
  ])("name tomorrow in %s", (locale, both, end, dry) => {
    // At 19:10 the hour from 14:00 tomorrow is 19 hours on.
    const at = "2026-12-27T19:10";
    expect(sayFor(locale, at, (i) => (i >= 19 && i < 22 ? 70 : 10))).toBe(both);
    expect(sayFor(locale, at, (i) => (i >= 3 && i < 7 ? 70 : 10))).toBe(end);
    expect(sayFor(locale, at, () => 10, 18)).toBe(dry);
  });

  it.each<[Locale, string, string]>([
    ["en", "Rain likely now", "Rain likely tomorrow from 14:00"],
    ["pt-BR", "Chuva provável agora", "Chuva provável amanhã a partir das 14h"],
    [
      "es",
      "Lluvia probable ahora",
      "Lluvia probable mañana a partir de las 14:00",
    ],
    [
      "fr",
      "Pluie probable maintenant",
      "Pluie probable demain à partir de 14 h",
    ],
    [
      "nl",
      "Nu waarschijnlijk regen",
      "Morgen waarschijnlijk regen vanaf 14:00",
    ],
    [
      "de",
      "Regen jetzt wahrscheinlich",
      "Regen wahrscheinlich morgen ab 14 Uhr",
    ],
  ])("name no end that nobody knows in %s", (locale, now, tomorrow) => {
    expect(sayFor(locale, "2026-12-27T15:10", () => 60)).toBe(now);
    expect(sayFor(locale, "2026-12-27T19:10", (i) => (i >= 19 ? 60 : 10))).toBe(
      tomorrow,
    );
    // The same open end, before midnight: the forecast stops at 23:00.
    const today = sayFor(
      locale,
      "2026-12-27T19:10",
      (i) => (i >= 2 ? 60 : 10),
      4,
    );
    expect(today).toContain("21");
    expect(today).not.toContain("23");
    expect(today).not.toMatch(TOMORROW[locale]);
  });
});
