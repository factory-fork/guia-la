import { describe, expect, it } from "vitest";

import type { Locale } from "@guia-la/core";

import { rainText } from "@/lib/weather";

import { LOCALES, catalogs, createT, getI18n } from "./index.js";

describe("i18n catalogs (D-14)", () => {
  it("ships all six locales", () => {
    expect([...LOCALES]).toEqual(["en", "pt-BR", "es", "fr", "nl", "de"]);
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
    "rain.now",
    "rain.later",
    "rain.none",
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
    for (const key of [
      "conditions.rain",
      "rain.now",
      "rain.later",
      "rain.none",
    ])
      expect(flat.get(key), key).toMatch(rain);
    expect(
      [...flat.values()].filter((text) => rain.test(text) && !hedge.test(text)),
    ).toEqual([]);
    expect(flat.get("rain.now")).toMatch(likely);
    expect(flat.get("rain.later")).toMatch(likely);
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
  const ZONE = "America/Belem";
  const FROM = Date.parse("2026-12-27T19:00:00Z");
  const TO = Date.parse("2026-12-27T21:00:00Z");
  const MIDNIGHT = Date.parse("2026-12-28T03:00:00Z");
  /** French may put a space that doesn't break before the h. */
  const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

  it.each(LOCALES)(
    "give the rain's hours by the island's 24 h in %s",
    (locale) => {
      const t = createT(locale);
      const [from, to, midnight] = HOURS[locale];
      const later = plain(
        rainText({ kind: "later", from: FROM, to: TO, chance: 70 }, ZONE, t),
      );
      // German may say "16 bis 18 Uhr".
      expect(later).toContain(locale === "de" ? "16" : from);
      expect(later).toContain(to);
      expect(
        plain(rainText({ kind: "now", until: MIDNIGHT, chance: 70 }, ZONE, t)),
      ).toContain(midnight);
      expect(rainText({ kind: "none", chance: 40 }, ZONE, t)).toBe(
        words(locale).get("rain.none"),
      );
      expect(plain(t("weather.hour", { hour: 16 }))).toBe(from);
      expect(t("weather.rain.chance", { chance: 70 })).toContain("70");
    },
  );

  it("say it in Portuguese as the owner's brief does", () => {
    const t = createT("pt-BR");
    expect(
      rainText({ kind: "later", from: FROM, to: TO, chance: 70 }, ZONE, t),
    ).toBe("Chuva provável das 16h às 18h");
    expect(t("weather.rain.chance", { chance: 70 })).toBe("chance de até 70%");
  });
});
