// 07-6b: translation review through PATCH. An editor who edits a translation
// without saying they reviewed it leaves the machine-translated flag alone;
// naming it in `reviewed` clears that locale only. The default locale's edit
// never touches the others.
import { OPERATIONS } from "@guia-la/contracts";
import { seedRows } from "@guia-la/db/test-support";
import { describe, expect, it } from "vitest";

import { EDITORS, IDS, world } from "../seed.test-helper";
import type { World } from "../seed.test-helper";
import {
  adminGet,
  adminPatch,
  auditRows,
  entry,
  sortedUuid,
} from "./places.test-helper";

/** One draft of A with the two locales; pt-BR is flagged machine translated. */
async function seedTranslated(w: World): Promise<string> {
  const id = sortedUuid(91);
  await seedRows(w.stand, w.a, "places", [
    {
      id,
      slug: "traduzido",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: {
        en: entry("SEED-A BASE"),
        "pt-BR": { ...entry("SEED-A MT"), machineTranslated: true },
      },
      source: "seed-A",
      sourceUrl: "https://example.invalid/a",
      checkedAt: new Date("2026-11-01T00:00:00.000Z"),
      license: "CC-BY-4.0",
      status: "draft",
    },
  ]);
  return id;
}

const flags = async (w: World, id: string) => {
  const res = await adminGet(w, "cotijuba", id, EDITORS.a);
  const { data } = (await res.json()) as {
    data: { content: Record<string, { machineTranslated: boolean }> };
  };
  return Object.fromEntries(
    Object.entries(data.content).map(([locale, e]) => [
      locale,
      e.machineTranslated,
    ]),
  );
};

describe("translation review", () => {
  it("keeps the flag when the edit does not claim a review", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      content: { "pt-BR": { ...entry("EDITED"), machineTranslated: true } },
    });
    expect(res.status).toBe(200);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
  });

  it("clears the flag of a reviewed locale, and the audit names only the locale", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      reviewed: ["pt-BR"],
    });
    expect(res.status).toBe(200);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": false });
    expect((await auditRows(w)).at(-1)).toMatchObject({
      after_summary:
        '{"version":2,"changed":["content"],"locales":["pt-BR"],"reviewed":["pt-BR"]}',
    });
  });

  it("an edit of one locale and a review of another records both flags and locale codes", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      content: { en: entry("NEW BASE") },
      reviewed: ["pt-BR"],
    });
    expect(res.status).toBe(200);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": false });
    expect((await auditRows(w)).at(-1)).toMatchObject({
      after_summary:
        '{"version":2,"changed":["content"],"locales":["en","pt-BR"],"reviewed":["pt-BR"]}',
    });
  });

  it("reviewed names a locale neither stored nor sent: 400 and nothing written", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      reviewed: ["es"],
    });
    expect(res.status).toBe(400);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("a stale version is 409 before the reviewed-locale check", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const bumped = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      lat: 1,
    });
    expect(bumped.status).toBe(200);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      reviewed: ["es"],
    });
    expect(res.status).toBe(409);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
    expect(await auditRows(w)).toHaveLength(1);
  });

  it("a locale sent machine translated and reviewed at once is 400", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      content: { "pt-BR": { ...entry("X"), machineTranslated: true } },
      reviewed: ["pt-BR"],
    });
    expect(res.status).toBe(400);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("editing the default locale leaves the translations flagged", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      content: { en: entry("NEW BASE") },
    });
    expect(res.status).toBe(200);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
  });

  it("a duplicate reviewed locale is 400 and writes nothing", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const body = {
      version: 1,
      content: { en: entry("X") },
      reviewed: ["en", "en"],
    };
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, body);
    expect(res.status, JSON.stringify(body)).toBe(400);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
    expect(await auditRows(w)).toHaveLength(0);
  });
});

describe("field-level translation review", () => {
  it.each([
    { review: "only the name", fields: ["name"], name: false, summary: true },
    {
      review: "only the summary",
      fields: ["summary"],
      name: true,
      summary: false,
    },
    {
      review: "both fields",
      fields: ["name", "summary"],
      name: false,
      summary: false,
    },
  ])(
    "PATCH reviewing $review clears only the reviewed flags",
    async ({ fields, name, summary }) => {
      const w = await world();
      const res = await adminPatch(w, "cotijuba", IDS.a.place, EDITORS.a, {
        version: 1,
        reviewed_fields: { "pt-BR": fields },
      });
      expect(res.status, "PATCH must accept reviewed_fields").toBe(200);

      const detail = await w.get(
        "/v1/destinations/cotijuba/places/praia?locale=pt-BR",
      );
      expect(detail.status).toBe(200);
      const { data } = OPERATIONS.getPlace.response.parse(await detail.json());
      expect(data.name).toEqual({
        value: "SEED-A praia pt",
        locale: "pt-BR",
        fallback: false,
        machineTranslated: name,
      });
      expect(data.summary).toEqual({
        value: "SEED-A praia pt summary",
        locale: "pt-BR",
        fallback: false,
        machineTranslated: summary,
      });
    },
  );

  it("public list and detail flag each field of a stored mixed-review translation", async () => {
    const w = await world();
    const translation = {
      ...entry("SEED-A MIXED"),
      machineTranslated: true,
      machineTranslatedFields: { name: false, summary: true },
    };
    await seedRows(w.stand, w.a, "places", [
      {
        id: sortedUuid(92),
        slug: "revisao-parcial",
        categoryId: "beach",
        lat: 0,
        lng: 0,
        content: { en: entry("SEED-A BASE"), "pt-BR": translation },
        source: "seed-A",
        sourceUrl: "https://example.invalid/a",
        checkedAt: new Date("2026-11-01T00:00:00.000Z"),
        license: "CC-BY-4.0",
        status: "published",
      },
    ]);
    await seedTranslated(w);
    const base = "/v1/destinations/cotijuba/places";
    const list = await w.get(base + "?locale=pt-BR");
    const detail = await w.get(base + "/revisao-parcial?locale=pt-BR");
    expect(list.status).toBe(200);
    expect(detail.status).toBe(200);
    const listed = OPERATIONS.listPlaces.response.parse(await list.json()).data;
    const { data } = OPERATIONS.getPlace.response.parse(await detail.json());
    expect(listed.some((place) => place.slug === "traduzido")).toBe(false);
    expect((await w.get(base + "/traduzido?locale=pt-BR")).status).toBe(404);
    const expected = {
      name: {
        value: translation.name,
        locale: "pt-BR",
        fallback: false,
        machineTranslated: false,
      },
      summary: {
        value: translation.summary,
        locale: "pt-BR",
        fallback: false,
        machineTranslated: true,
      },
    };
    expect
      .soft(listed.find((place) => place.slug === data.slug))
      .toMatchObject(expected);
    expect(data).toMatchObject(expected);
  });
});
