// The spreadsheet as the content file. Every name, place and number here is made up.
import { describe, expect, it, vi } from "vitest";

import {
  checkedPlaceSchema,
  parseCheckedContent,
} from "../../packages/contracts/src/checked-content";
import { contentFromSheet } from "./sheet-content";
import type { Sheet, Workbook } from "./xlsx";

const letter = (number: number) => String.fromCharCode(64 + number);

/** A tab whose row 1 holds its headings. The rows given start at row 4. */
function table(headings: string[], ...rows: Record<string, string>[]): Sheet {
  const column = new Map(
    headings.map((heading, n) => [heading, letter(n + 1)]),
  );
  return new Map([
    [
      1,
      Object.fromEntries(
        headings.map((heading, n) => [letter(n + 1), heading]),
      ),
    ],
    [2, { A: "What this column is for" }],
    [3, { A: "An example" }],
    ...rows.map((cells, n) => [
      n + 4,
      Object.fromEntries(
        Object.entries(cells).map(([heading, text]) => [
          column.get(heading) ?? heading,
          text,
        ]),
      ),
    ]),
  ]);
}

const PLACE_HEADINGS = [
  "Name",
  "Status",
  "Type",
  "Description",
  "Location",
  "Who confirmed it",
  "Page or map link",
  "Checked on",
  "What's there",
  "How to get there",
  "Notes",
];
const BOAT_HEADINGS = [
  "From",
  "Status",
  "To",
  "Operator",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
  "Departure times",
  "Valid from",
  "Valid until",
  "Exceptions",
  "Who confirmed it",
  "Page or map link",
  "Checked on",
];
const SERVICE_HEADINGS = [
  "Driver's name",
  "Status",
  "Vehicle",
  "Phone",
  "WhatsApp",
  "Said yes",
  "Asked on",
  "Days and hours",
  "Where they go",
  "Starting price",
  "How to pay",
];
const PHOTO_HEADINGS = [
  "Place",
  "Status",
  "File name",
  "What it shows",
  "Author's credit",
  "Permission on",
  "No recognizable person",
];
/** What a spreadsheet shows in a cell whose formula went wrong. */
const ERRORS = [
  "#DIV/0!",
  "#N/A",
  "#NAME?",
  "#NULL!",
  "#NUM!",
  "#REF!",
  "#VALUE!",
  "#ERROR!",
  "#SPILL!",
  "#CALC!",
];

const START = (name = "", email = ""): Sheet =>
  new Map([
    [2, { A: "How to fill this in" }],
    [5, { A: "Name, a role or organization", B: name }],
    [6, { A: "Email", B: email }],
  ]);
const CONTACT = {
  name: "Associação de exemplo",
  email: "guia@example.org",
};

/** A workbook with the tabs given; the others are empty. */
function workbook(tabs: Record<string, Sheet> = {}): Workbook {
  return new Map(
    Object.entries({
      Start: START(CONTACT.name, CONTACT.email),
      Places: table(PLACE_HEADINGS),
      Boats: table(BOAT_HEADINGS),
      "Moto-taxi": table(SERVICE_HEADINGS),
      Photos: table(PHOTO_HEADINGS),
      ...tabs,
    }),
  );
}

/** A Ready place with nothing wrong with it. */
const place = (cells: Record<string, string> = {}) => ({
  Name: "Praia de exemplo",
  Status: "Ready",
  Type: "beach",
  Description: "Uma praia de exemplo.",
  Location: "-1.24, -48.55",
  "Who confirmed it": "Associação de exemplo",
  "Page or map link": "https://example.org/lugares",
  "Checked on": "2026-12-20",
  ...cells,
});

type File = {
  contact?: unknown;
  places: Record<string, unknown>[];
  boats: Record<string, unknown>[];
  services: Record<string, unknown>[];
};

/** The day each test runs on, so that none depends on the real date. */
const TODAY = "2026-12-31";

/**
 * The file and its lists as read on `today`. It is TODAY unless a test asks
 * for the real day, in Belém, with `null`.
 */
const read = (
  tabs: Record<string, Sheet> = {},
  today: string | null = TODAY,
) => {
  const { content, ...said } = contentFromSheet(
    workbook(tabs),
    today ?? undefined,
  );
  return { file: content as File, ...said };
};

describe("contentFromSheet", () => {
  it("writes a file that a launch accepts", () => {
    const { file, left, notes } = read({
      Places: table(PLACE_HEADINGS, place()),
    });
    expect(file.contact).toEqual(CONTACT);
    expect(parseCheckedContent(file, "pt-BR")).toMatchObject({ ok: true });
    expect(left).toEqual([]);
    expect(notes).toEqual([]);
  });

  it("leaves the contact out when the Start tab has no name or no email", () => {
    const { file } = read({ Start: START("Associação de exemplo") });
    expect(file).not.toHaveProperty("contact");
    expect(parseCheckedContent(file, "pt-BR")).toMatchObject({
      ok: false,
      error: {
        message: expect.stringContaining(
          "visitors need someone to report a mistake to",
        ),
      },
    });
  });

  it("names a tab, a heading or a Start row that isn't there", () => {
    const noBoats = workbook();
    noBoats.delete("Boats");
    expect(() => contentFromSheet(noBoats)).toThrow(
      "the spreadsheet has no Boats tab",
    );
    const noEmail = workbook();
    noEmail.set(
      "Start",
      new Map([[5, { A: "Name, a role or organization", B: "Alguém" }]]),
    );
    expect(() => contentFromSheet(noEmail)).toThrow(
      'with an "Email" row under it',
    );
    const places = table(PLACE_HEADINGS);
    delete places.get(1)?.H;
    expect(() => read({ Places: places })).toThrow(
      'the Places tab has no column headed "Checked on"',
    );
  });

  it("counts an error cell in the contact as empty", () => {
    const start = START(CONTACT.name, CONTACT.email);
    start.set(5, { A: "Name, a role or organization", B: "#N/A" });
    expect(read({ Start: start }).file).not.toHaveProperty("contact");
    start.set(5, { A: "Name, a role or organization", B: CONTACT.name });
    start.set(6, { A: "Email", B: "#DIV/0!" });
    expect(read({ Start: start }).file).not.toHaveProperty("contact");
  });

  it("name a Ready row that has no name, and pass over any other row without one", () => {
    const { file, left } = read({
      Places: table(
        PLACE_HEADINGS,
        { Status: "Ready" },
        { Status: "Draft" },
        {},
      ),
      Boats: table(BOAT_HEADINGS, { Status: "Ready" }, { Status: "" }),
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        { Status: "Ready" },
        { Status: "Checking" },
      ),
    });
    expect([file.places, file.boats, file.services]).toEqual([[], [], []]);
    expect(left).toEqual([
      "Places row 4: it has no Name",
      "Boats row 4: it has no From",
      "Moto-taxi row 4: it has no Driver's name",
    ]);
  });
});

describe("places", () => {
  it("find their columns by heading, wherever the headings are", () => {
    const moved = PLACE_HEADINGS.map((heading) =>
      heading === "Type"
        ? "Location"
        : heading === "Location"
          ? "Type"
          : heading,
    );
    const [first] = read({ Places: table(moved, place()) }).file.places;
    expect(first).toMatchObject({
      category: "beach",
      location: { lat: -1.24, lng: -48.55 },
    });
  });

  it("read a place from its row", () => {
    const [first] = read({
      Places: table(
        PLACE_HEADINGS,
        place({
          "Page or map link": "https://www.openstreetmap.org/way/1",
          "Checked on": "45292",
          "What's there": "Bar, banheiros e estacionamento",
          "How to get there": "A pé a partir do trapiche.",
        }),
      ),
    }).file.places;
    expect(first).toEqual({
      slug: "praia-de-exemplo",
      category: "beach",
      location: { lat: -1.24, lng: -48.55 },
      content: {
        "pt-BR": {
          name: "Praia de exemplo",
          summary: "Uma praia de exemplo.",
          machineTranslated: false,
        },
      },
      offers: ["drinks", "toilets", "parking"],
      howToGetThere: { "pt-BR": "A pé a partir do trapiche." },
      source: "Associação de exemplo",
      sourceUrl: "https://www.openstreetmap.org/way/1",
      checkedAt: "2024-01-01",
      license: "© colaboradores do OpenStreetMap (ODbL)",
    });
  });

  it("read a date from an Excel number or from text", () => {
    // Two of these days are after TODAY, and "Checked on" may not be.
    const checked = (text: string) =>
      read(
        { Places: table(PLACE_HEADINGS, place({ "Checked on": text })) },
        "9999-12-31",
      ).file.places[0]?.checkedAt;
    expect(checked("46384.0")).toBe("2026-12-28");
    expect(checked("46388")).toBe("2027-01-01");
    expect(checked("2027-03-15")).toBe("2027-03-15");
    expect(checked("2027-02-29")).toBeUndefined();
  });
  it("leave out a text that still asks to be checked, and never repeat the Notes", () => {
    const { file, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({
          Name: "Pousada de exemplo",
          Type: "stay",
          "What's there": "Quartos, confirmar o café da manhã",
          "How to get there": "De barco, horário pendente",
          Notes: "Pedir para confirmar o preço",
        }),
      ),
    });
    const [first] = file.places;
    expect(first).not.toHaveProperty("offers");
    expect(first).not.toHaveProperty("howToGetThere");
    expect(notes).toEqual([
      'Places row 4, Pousada de exemplo: "How to get there" is left out: it is not checked yet',
      'Places row 4, Pousada de exemplo: "What\'s there" is left out: it is not checked yet',
      "Places row 4, Pousada de exemplo: its Notes still ask to confirm something",
    ]);
    expect(JSON.stringify([file, notes])).not.toContain("preço");
  });

  it("name each row they leave out, with the reason", () => {
    const { file, left } = read({
      Places: table(
        PLACE_HEADINGS,
        place(),
        place({ Name: "Cachoeira de exemplo", Status: "Draft" }),
        place({ Name: "Mirante de exemplo", Type: "viewpoint" }),
        place({ Name: "Pier de exemplo", Location: "perto do trapiche" }),
        place({ Name: "Longe de exemplo", Location: "-1.5, -48.6" }),
        place({ Name: "Sítio de exemplo", "Checked on": "20/12/2026" }),
        place({
          Name: "Praia de exemplo",
          Notes: "Confirmar com a associação",
        }),
        { Status: "Ready", Location: "-1.24, -48.55" },
        place({ Name: "!!!", Type: "service" }),
      ),
    });
    expect(file.places.map((row) => row.slug)).toEqual(["praia-de-exemplo"]);
    expect(left).toEqual([
      "Places row 5, Cachoeira de exemplo: Draft",
      'Places row 6, Mirante de exemplo: its Type "viewpoint" isn\'t one of: beach, restaurant, stay, waterfall, trail, culture, attraction, service',
      // A location is a pair of long numbers, so the cell is never repeated.
      'Places row 7, Pier de exemplo: its Location can\'t be read. Write it as "lat, lng"',
      "Places row 8, Longe de exemplo: its location isn't on the island",
      'Places row 9, Sítio de exemplo: "Checked on" isn\'t a date',
      "Places row 10, Praia de exemplo: its slug is the same as row 4's, which is kept",
      // Row 11 says Ready and has no Name.
      "Places row 11: it has no Name",
      "Places row 12, !!!: its name has no letter or digit, so it has no slug",
    ]);
  });

  it.each([
    ["Restaurantes e petiscos", ["food"]],
    ["Bar, bares e bebidas", ["drinks"]],
    ["Banheiro e banheiros", ["toilets"]],
    [
      "Quartos com banheiro privativo e um banheiro público",
      ["toilets", "stay"],
    ],
    [
      "Chuveiro, ducha, sombra e estacionamento",
      ["shower", "shade", "parking"],
    ],
    ["Cabanas, suítes, chalés e camping", ["stay"]],
    ["Acesso para cadeirantes, cadeira de rodas", ["wheelchair"]],
    ["Aceita cartão e Pix", ["card", "pix"]],
    ["Café da manhã, almoço e refeições", ["food"]],
    ["Um barco e um banheiro", ["toilets"]],
    [
      "Sombra, comida, bar, banheiro, chuveiro, estacionamento, quartos, cadeirante, cartão, pix",
      [
        "food",
        "drinks",
        "toilets",
        "shower",
        "shade",
        "parking",
        "stay",
        "wheelchair",
        "card",
        "pix",
      ],
    ],
    ["Pedalinhos e tirolesa", []],
  ])('read "%s" as the offers %j', (whatsThere, offers) => {
    const { file, notes } = read({
      Places: table(PLACE_HEADINGS, place({ "What's there": whatsThere })),
    });
    expect(file.places[0]?.offers ?? []).toEqual(offers);
    if (offers.length === 0) {
      expect(notes).toEqual([
        `Places row 4, Praia de exemplo: nothing in "What's there" is known, so it has no offers: ${whatsThere}`,
      ]);
    } else {
      // The site shows the ids, not the text, so the text is shown beside them.
      expect(notes).toEqual([
        `Places row 4, Praia de exemplo: "What's there" is read as: ${offers.join(", ")}. The cell says: ${whatsThere}`,
      ]);
    }
  });

  it("leaves out a \"What's there\" that says what there isn't", () => {
    const { file, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ "What's there": "Sem banheiro; não aceita cartão" }),
      ),
    });
    expect(file.places[0]).not.toHaveProperty("offers");
    expect(notes).toEqual([
      "Places row 4, Praia de exemplo: \"What's there\" says what there isn't, so it has no offers. Write only what there is",
    ]);
  });

  it.each([
    "Sem",
    "Não",
    "Nem",
    "Nenhum",
    "Nenhuma",
    "Nunca",
    "Falta",
    "Exceto",
  ])('reads the whole word "%s" in "What\'s there" as a denial', (word) => {
    const { file, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({
          Name: `Praia ${word} de exemplo`,
          "What's there": `Bar, sombra, ${word} banheiro`,
        }),
      ),
    });
    expect(file.places[0]).not.toHaveProperty("offers");
    expect(notes).toEqual([
      `Places row 4, Praia ${word} de exemplo: "What's there" says what there isn't, so it has no offers. Write only what there is`,
    ]);
  });

  it('still reads "Bar e sombra" as drinks and shade', () => {
    // "Semana" only starts like a denial.
    const { file, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ "What's there": "Bar e sombra" }),
        place({
          Name: "Sempre de exemplo",
          "What's there": "Semana inteira, bar e sombra",
        }),
      ),
    });
    expect(file.places.map((row) => row.offers)).toEqual([
      ["drinks", "shade"],
      ["drinks", "shade"],
    ]);
    expect(notes).toEqual([
      'Places row 4, Praia de exemplo: "What\'s there" is read as: drinks, shade. The cell says: Bar e sombra',
      'Places row 5, Sempre de exemplo: "What\'s there" is read as: drinks, shade. The cell says: Semana inteira, bar e sombra',
    ]);
  });

  it.each([
    "fechado",
    "fechada",
    "fechados",
    "fechadas",
    "em obras",
    "em manutenção",
    "em construção",
    "interditado",
    "interditada",
    "interditados",
    "interditadas",
    "desativado",
    "desativada",
    "desativados",
    "desativadas",
    "quebrado",
    "quebrada",
    "quebrados",
    "quebradas",
    "em reforma",
  ])('reads "%s" in "What\'s there" as a denial', (word) => {
    const { file, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ "What's there": `Bar, sombra, ${word}` }),
      ),
    });
    expect(file.places[0]).not.toHaveProperty("offers");
    expect(notes).toEqual([
      "Places row 4, Praia de exemplo: \"What's there\" says what there isn't, so it has no offers. Write only what there is",
    ]);
  });

  it('still reads "Bar que fecha às 18h, sombra" as drinks and shade', () => {
    // "Fecha" and "obra" are other words: only what is closed is a denial.
    const { file, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({
          "What's there": "Bar que fecha às 18h, sombra e loja de obras",
        }),
      ),
    });
    expect(file.places[0]?.offers).toEqual(["drinks", "shade"]);
    expect(notes).toEqual([
      'Places row 4, Praia de exemplo: "What\'s there" is read as: drinks, shade. The cell says: Bar que fecha às 18h, sombra e loja de obras',
    ]);
  });

  it.each([
    ["Name", "Praia de exemplo, a confirmar"],
    ["Description", "Uma praia de exemplo, a confirmar."],
    ["Who confirmed it", "Associação de exemplo, a confirmar"],
  ])(
    'leaves out a place whose "%s" still has to be confirmed',
    (heading, text) => {
      const { file, left, notes } = read({
        Places: table(PLACE_HEADINGS, place({ [heading]: text })),
      });
      expect(file.places).toEqual([]);
      expect(left).toEqual([
        `Places row 4, ${heading === "Name" ? text : "Praia de exemplo"}: its "${heading}" isn't checked yet, so the place stays out`,
      ]);
      expect(notes).toEqual([]);
    },
  );

  it.each(["What's there", "How to get there"])(
    'leaves the "%s" of a place out when it still has to be confirmed',
    (heading) => {
      const field = heading === "What's there" ? "offers" : "howToGetThere";
      const { file, notes } = read({
        Places: table(
          PLACE_HEADINGS,
          place({ [heading]: "Bar e sombra, a confirmar" }),
        ),
      });
      expect(file.places[0]).toMatchObject({ slug: "praia-de-exemplo" });
      expect(file.places[0]).not.toHaveProperty(field);
      expect(notes).toEqual([
        `Places row 4, Praia de exemplo: "${heading}" is left out: it is not checked yet`,
      ]);
    },
  );

  it('leaves the "What\'s there" of a place out when it asks something', () => {
    const { file, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ "What's there": "Bar e sombra, tem chuveiro?" }),
      ),
    });
    expect(file.places[0]).not.toHaveProperty("offers");
    expect(notes).toEqual([
      'Places row 4, Praia de exemplo: "What\'s there" is left out: it is not checked yet',
    ]);
  });

  it("leave out a place without the text and the link it needs, and keep its slug free", () => {
    const { file, left } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ Description: "" }),
        place({ "Who confirmed it": " " }),
        place({ "Page or map link": "example.org/lugares" }),
        place({ "Page or map link": "ftp://example.org/lugares" }),
        place({ "Page or map link": "" }),
        place(),
      ),
    });
    // Row 9 has the same name as the five before it and takes their slug.
    expect(file.places.map((row) => row.slug)).toEqual(["praia-de-exemplo"]);
    expect(left).toEqual([
      "Places row 4, Praia de exemplo: its Description is empty",
      'Places row 5, Praia de exemplo: "Who confirmed it" is empty',
      'Places row 6, Praia de exemplo: its "Page or map link" "example.org/lugares" isn\'t an http or https link',
      'Places row 7, Praia de exemplo: its "Page or map link" "ftp://example.org/lugares" isn\'t an http or https link',
      'Places row 8, Praia de exemplo: "Page or map link" is empty',
    ]);
  });

  it.each([
    "https://example.org/lugares",
    "http://example.org",
    "HTTPS://EXAMPLE.ORG/A",
    "example.org/lugares",
    "https://",
    "mailto:guia@example.org",
    "//example.org/x",
  ])(
    'keeps a place whose "Page or map link" is "%s" exactly when the contract takes it',
    (link) => {
      const { file } = read({
        Places: table(PLACE_HEADINGS, place({ "Page or map link": link })),
      });
      const taken = checkedPlaceSchema.shape.sourceUrl.safeParse(link).success;
      expect(file.places).toHaveLength(taken ? 1 : 0);
    },
  );

  it.each([
    "https://www.openstreetmap.org/way/1",
    "https://openstreetmap.org/node/2",
    "https://osm.org/way/1",
    "https://www.osm.org/way/1",
    "http://OSM.ORG/go/0ABC",
  ])('gives a place linked to "%s" the OpenStreetMap licence', (link) => {
    const { file } = read({
      Places: table(PLACE_HEADINGS, place({ "Page or map link": link })),
    });
    expect(file.places[0]?.license).toBe(
      "© colaboradores do OpenStreetMap (ODbL)",
    );
  });

  it.each([
    "https://example.org/osm.org/way/1",
    "https://osm.org.br/way/1",
    "https://myosm.org/way/1",
  ])('gives a place linked to "%s" reserved rights', (link) => {
    const { file } = read({
      Places: table(PLACE_HEADINGS, place({ "Page or map link": link })),
    });
    expect(file.places[0]?.license).toBe("Direitos reservados");
  });
});
/** A Ready boat with nothing wrong with it. */
const boat = (cells: Record<string, string> = {}) => ({
  From: "Belém (exemplo)",
  Status: "Ready",
  To: "Cotijuba (exemplo)",
  Operator: "Barco de exemplo",
  Mon: "1",
  Tue: "0",
  Wed: "1",
  Thu: "0",
  Fri: "1",
  Sun: "1",
  "Departure times": "11:00, 7:00, 7:00",
  "Valid from": "2026-12-01",
  "Valid until": "2027-03-31",
  Exceptions: "",
  "Who confirmed it": "Associação de exemplo",
  "Page or map link": "https://example.org/barcos",
  "Checked on": "2026-12-20",
  ...cells,
});

describe("boats", () => {
  it("read a boat from its row", () => {
    const [first] = read({ Boats: table(BOAT_HEADINGS, boat()) }).file.boats;
    expect(first).toEqual({
      slug: "belem-exemplo-cotijuba-exemplo",
      from: "Belém (exemplo)",
      to: "Cotijuba (exemplo)",
      operator: "Barco de exemplo",
      days: ["mon", "wed", "fri", "sun"],
      departures: ["07:00", "11:00"],
      exceptions: [],
      validFrom: "2026-12-01",
      validUntil: "2027-03-31",
      source: "Associação de exemplo",
      sourceUrl: "https://example.org/barcos",
      checkedAt: "2026-12-20",
      license: "Direitos reservados",
    });
  });

  it("read exceptions, in the year that falls inside the timetable's dates", () => {
    const [first] = read({
      Boats: table(
        BOAT_HEADINGS,
        boat({
          Exceptions:
            "25 DEZ: no boats\n1 Jan: 08:00, 10:00, 08:00; 2 janeiro: No boats",
        }),
      ),
    }).file.boats;
    expect(first.exceptions).toEqual([
      { date: "2026-12-25", kind: "cancelled" },
      { date: "2027-01-01", kind: "added", departures: ["08:00", "10:00"] },
      { date: "2027-01-02", kind: "cancelled" },
    ]);
  });

  describe("an exception with times", () => {
    const adds = (entry: string) =>
      `Boats row 4, Belém (exemplo): its exception "${entry}" adds to the usual times, which still run that day. To replace them, write "25 Dec: no boats; 25 Dec: 08:00, 10:00"`;

    it("is named in a note when the boat runs that day", () => {
      // 25 December 2026 is a Friday, and the boat runs on Fridays.
      const { file, notes } = read({
        Boats: table(
          BOAT_HEADINGS,
          boat({ Exceptions: "25 Dec: 08:00, 10:00" }),
        ),
      });
      expect(file.boats[0]?.exceptions).toEqual([
        { date: "2026-12-25", kind: "added", departures: ["08:00", "10:00"] },
      ]);
      expect(notes).toEqual([adds("25 Dec: 08:00, 10:00")]);
    });

    it("is named once for each entry", () => {
      const { notes } = read({
        Boats: table(
          BOAT_HEADINGS,
          boat({ Exceptions: "25 Dec: 08:00, 10:00; 1 Jan 2027: 10:00" }),
        ),
      });
      expect(notes).toEqual([
        adds("25 Dec: 08:00, 10:00"),
        adds("1 Jan 2027: 10:00"),
      ]);
    });

    it("needs no note when the same day also says no boats", () => {
      const { file, notes } = read({
        Boats: table(
          BOAT_HEADINGS,
          boat({ Exceptions: "25 Dec: no boats; 25 Dec: 08:00, 10:00" }),
        ),
      });
      expect(file.boats[0]?.exceptions).toEqual([
        { date: "2026-12-25", kind: "cancelled" },
        { date: "2026-12-25", kind: "added", departures: ["08:00", "10:00"] },
      ]);
      expect(notes).toEqual([]);
    });

    it("needs no note on a day the boat doesn't run", () => {
      // 26 December 2026 is a Saturday, and the boat doesn't run on Saturdays.
      const { file, notes } = read({
        Boats: table(
          BOAT_HEADINGS,
          boat({ Exceptions: "26 Dec: 08:00, 10:00" }),
        ),
      });
      expect(file.boats[0]?.exceptions).toEqual([
        { date: "2026-12-26", kind: "added", departures: ["08:00", "10:00"] },
      ]);
      expect(notes).toEqual([]);
    });
  });

  it.each([
    ["From", "Belém (exemplo), a confirmar", "Belém (exemplo), a confirmar"],
    ["To", "Cotijuba (exemplo), a confirmar", "Belém (exemplo)"],
    ["Operator", "Barco de exemplo, pendente", "Belém (exemplo)"],
    ["Departure times", "11:00, 7:00, verificar", "Belém (exemplo)"],
    ["Exceptions", "25 Dec: no boats, verificar", "Belém (exemplo)"],
    [
      "Who confirmed it",
      "Associação de exemplo, a confirmar",
      "Belém (exemplo)",
    ],
  ])(
    'leaves out a boat whose "%s" still has to be confirmed',
    (heading, text, name) => {
      const { file, left, notes } = read({
        Boats: table(BOAT_HEADINGS, boat({ [heading]: text })),
      });
      expect(file.boats).toEqual([]);
      expect(left).toEqual([
        `Boats row 4, ${name}: its "${heading}" isn't checked yet, so the boat stays out`,
      ]);
      expect(notes).toEqual([]);
    },
  );

  it("leaves out a boat whose Exceptions still have to be confirmed, with the entry that is confirmed", () => {
    // Published with no exception, the boat would sail on the day it says no boats.
    const { file, left, notes } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat({
          Exceptions: "25 Dec: no boats; 1 Jan: 08:00, 10:00, verificar",
        }),
      ),
    });
    expect(file.boats).toEqual([]);
    expect(left).toEqual([
      'Boats row 4, Belém (exemplo): its "Exceptions" isn\'t checked yet, so the boat stays out',
    ]);
    expect(notes).toEqual([]);
  });

  it("gives a boat linked to osm.org the OpenStreetMap licence", () => {
    const { file } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat({ "Page or map link": "https://www.osm.org/way/1" }),
      ),
    });
    expect(file.boats[0]?.license).toBe(
      "© colaboradores do OpenStreetMap (ODbL)",
    );
  });

  it("say when a boat has no page or map link, and give it cotiju.app", () => {
    const { file, notes } = read({
      Boats: table(BOAT_HEADINGS, boat({ "Page or map link": "" })),
    });
    expect(file.boats[0]?.sourceUrl).toBe("https://cotiju.app/");
    expect(notes).toEqual([
      "Boats row 4, Belém (exemplo): its page or map link is empty, so the file says https://cotiju.app/",
    ]);
  });

  it("leave out a second timetable with the same route, operator and start date", () => {
    const { file, left } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat(),
        boat({ Operator: "Lancha de exemplo" }),
        boat({ Operator: "Lancha de exemplo" }),
      ),
    });
    // The first two differ by their operator, so each has its own slug.
    expect(file.boats.map((row) => row.slug)).toEqual([
      "belem-exemplo-cotijuba-exemplo",
      "belem-exemplo-cotijuba-exemplo-lancha-de-exemplo",
    ]);
    expect(left).toEqual([
      "Boats row 6, Belém (exemplo): its route, operator and start date are the same as row 5's, which is kept",
    ]);
  });

  it("give every boat the site keeps its own slug, and lose none of them", () => {
    const { file, left, notes } = read({
      Places: table(PLACE_HEADINGS, place()),
      Boats: table(
        BOAT_HEADINGS,
        boat(),
        boat({ Operator: "Lancha de exemplo" }),
        boat({ Operator: "Lancha de exemplo", "Valid from": "2027-01-01" }),
        boat({ "Valid from": "2027-01-01" }),
        boat({ "Valid from": "2027-02-01" }),
        boat({ To: "Outra ilha (exemplo)", Operator: "Ferry de exemplo" }),
        // Three more on that route, with operators a slug writes the same
        // way. The third finds every slug taken.
        boat({
          To: "Outra ilha (exemplo)",
          Operator: "Vai de exemplo. Volta",
        }),
        boat({ To: "Outra ilha (exemplo)", Operator: "Vai de exemplo Volta" }),
        boat({
          To: "Outra ilha (exemplo)",
          Operator: "Vai de exemplo - Volta",
        }),
      ),
    });
    expect(
      file.boats.map((row) => [row.slug, row.operator, row.validFrom]),
    ).toEqual([
      ["belem-exemplo-cotijuba-exemplo", "Barco de exemplo", "2026-12-01"],
      [
        "belem-exemplo-cotijuba-exemplo-lancha-de-exemplo",
        "Lancha de exemplo",
        "2026-12-01",
      ],
      [
        "belem-exemplo-cotijuba-exemplo-lancha-de-exemplo-2027-01-01",
        "Lancha de exemplo",
        "2027-01-01",
      ],
      [
        "belem-exemplo-cotijuba-exemplo-barco-de-exemplo",
        "Barco de exemplo",
        "2027-01-01",
      ],
      [
        "belem-exemplo-cotijuba-exemplo-barco-de-exemplo-2027-02-01",
        "Barco de exemplo",
        "2027-02-01",
      ],
      ["belem-exemplo-outra-ilha-exemplo", "Ferry de exemplo", "2026-12-01"],
      [
        "belem-exemplo-outra-ilha-exemplo-vai-de-exemplo-volta",
        "Vai de exemplo. Volta",
        "2026-12-01",
      ],
      [
        "belem-exemplo-outra-ilha-exemplo-vai-de-exemplo-volta-2026-12-01",
        "Vai de exemplo Volta",
        "2026-12-01",
      ],
      [
        "belem-exemplo-outra-ilha-exemplo-vai-de-exemplo-volta-2026-12-01-2",
        "Vai de exemplo - Volta",
        "2026-12-01",
      ],
    ]);
    expect(left).toEqual([]);
    expect(notes).toEqual([]);
    // The contract agrees: no slug and no timetable is used twice.
    expect(parseCheckedContent(file, "pt-BR")).toMatchObject({ ok: true });
  });

  it("leave out a boat without the text and the link it needs", () => {
    const { file, left, notes } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat({ To: "" }),
        boat({ Operator: "" }),
        boat({ "Who confirmed it": "" }),
        boat({ "Page or map link": "example.org/barcos" }),
        // An empty link is still allowed: the file then says cotiju.app.
        boat({ "Page or map link": "" }),
      ),
    });
    expect(file.boats.map((row) => row.slug)).toEqual([
      "belem-exemplo-cotijuba-exemplo",
    ]);
    expect(file.boats[0]?.sourceUrl).toBe("https://cotiju.app/");
    expect(left).toEqual([
      "Boats row 4, Belém (exemplo): its To is empty",
      "Boats row 5, Belém (exemplo): its Operator is empty",
      'Boats row 6, Belém (exemplo): "Who confirmed it" is empty',
      'Boats row 7, Belém (exemplo): its "Page or map link" "example.org/barcos" isn\'t an http or https link',
    ]);
    expect(notes).toEqual([
      "Boats row 8, Belém (exemplo): its page or map link is empty, so the file says https://cotiju.app/",
    ]);
  });

  it("name each row they leave out, with the reason", () => {
    const noDay = Object.fromEntries(
      ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => [
        day,
        "0",
      ]),
    );
    const at = (row: number) => `Boats row ${row}, Belém (exemplo): `;
    const unreadable = (entry: string) =>
      `its exception "${entry}" can't be read. Write "25 Dec: no boats" or "25 Dec: 08:00, 10:00"`;
    const { file, left } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat(),
        boat({ Status: "Checking" }),
        boat({ Sun: "yes" }),
        boat(noDay),
        boat({ "Departure times": "7h, 11:00" }),
        boat({ "Valid until": "31/03/2027" }),
        boat({ "Valid until": "2026-06-01" }),
        boat({ Exceptions: "Natal: no boats" }),
        boat({ Exceptions: "29 Feb: no boats" }),
        boat({ Exceptions: "25 Dec: sem barcos" }),
        boat({ Exceptions: "25 Dec: 7h" }),
        boat({ Exceptions: "25 Dec: no boats", "Valid until": "2027-12-31" }),
      ),
    });
    expect(file.boats).toHaveLength(1);
    expect(left).toEqual([
      at(5) + "Checking",
      at(6) + 'its Sun cell says "yes": tick it with 1 or leave 0',
      at(7) + "no day is ticked",
      at(8) + '"Departure times" isn\'t a list of times such as 7:00, 11:30',
      at(9) + '"Valid until" isn\'t a date',
      at(10) +
        "its Valid until (2026-06-01) is before its Valid from (2026-12-01)",
      at(11) + unreadable("Natal: no boats"),
      at(12) +
        'its exception "29 Feb: no boats" is outside 2026-12-01 to 2027-03-31',
      at(13) + unreadable("25 Dec: sem barcos"),
      at(14) + unreadable("25 Dec: 7h"),
      at(15) +
        'its exception "25 Dec: no boats" is in two years from 2026-12-01 to 2027-12-31. Write the year, as "25 Dec 2027: no boats"',
    ]);
  });
});
/** A Ready driver who said yes. No real line has this number: none starts with 0 after its area code. */
const driver = (cells: Record<string, string> = {}) => ({
  "Driver's name": "Condutor de exemplo",
  Status: "Ready",
  Vehicle: "Moto",
  Phone: "91 00000-0001",
  WhatsApp: "1",
  "Said yes": "1",
  "Asked on": "2026-12-18",
  "Days and hours": "Todos os dias, 7h às 19h",
  "Where they go": "A ilha toda",
  "Starting price": "A partir de R$ 15",
  "How to pay": "Dinheiro e Pix",
  ...cells,
});

const drivers = (cells: Record<string, string> = {}) =>
  read({ "Moto-taxi": table(SERVICE_HEADINGS, driver(cells)) }).file
    .services[0];

describe("moto-taxis", () => {
  it("read a driver from their row", () => {
    expect(drivers()).toEqual({
      slug: "condutor-de-exemplo",
      name: "Condutor de exemplo",
      vehicle: "moto",
      phone: "+55 91 00000-0001",
      whatsapp: true,
      consent: {
        consentedAt: "2026-12-18",
        recordedBy: "Equipe do guia",
        scope: "nome e telefone no cotiju.app",
      },
      hours: {
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        from: "07:00",
        until: "19:00",
      },
      area: "A ilha toda",
      priceFrom: 15,
      payments: ["cash", "pix"],
      source: "Informado pelo condutor",
      sourceUrl: "https://cotiju.app/",
      checkedAt: "2026-12-18",
      license: "Direitos reservados",
    });
  });

  it.each([
    [
      "Seg a sáb, 7h às 18h30",
      {
        days: ["mon", "tue", "wed", "thu", "fri", "sat"],
        from: "07:00",
        until: "18:30",
      },
    ],
    [
      "Sex, sáb e dom, 08:00 às 17:00",
      { days: ["fri", "sat", "sun"], from: "08:00", until: "17:00" },
    ],
    [
      "Seg, qua e sex, 9h às 12h",
      { days: ["mon", "wed", "fri"], from: "09:00", until: "12:00" },
    ],
    [
      "Segunda a sexta-feira, 8h às 17h",
      {
        days: ["mon", "tue", "wed", "thu", "fri"],
        from: "08:00",
        until: "17:00",
      },
    ],
  ])('read "%s" as the hours %j', (text, hours) => {
    expect(drivers({ "Days and hours": text })?.hours).toEqual(hours);
  });

  it("keep a number that already has its country's code, and read a price", () => {
    expect(
      drivers({ Phone: "+55 91 00000-0001", "Starting price": "R$ 12,50" }),
    ).toMatchObject({
      phone: "+55 91 00000-0001",
      priceFrom: 12.5,
    });
  });

  it("leave out a driver who hasn't said yes, and never print a number", () => {
    const { file, left, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver(),
        driver({ "Driver's name": "Segundo de exemplo", "Said yes": "0" }),
        driver({ "Driver's name": "Terceiro de exemplo", "Said yes": "" }),
        driver({ "Driver's name": "Quarto de exemplo", "Asked on": "sexta" }),
        driver({
          "Driver's name": "Quinto de exemplo",
          Phone: "sem número 00000-0002",
        }),
        driver({
          "Driver's name": "Sexto de exemplo",
          Vehicle: "bicicleta",
        }),
        driver({
          "Driver's name": "Sétimo de exemplo",
          "Days and hours": "meu número é 00000-0001",
          "Starting price": "barato",
          "How to pay": "no fim do mês",
          WhatsApp: "sim",
        }),
      ),
    });
    expect(file.services.map((row) => row.slug)).toEqual([
      "condutor-de-exemplo",
      "setimo-de-exemplo",
    ]);
    expect(left).toEqual([
      'Moto-taxi row 5, Segundo de exemplo: "Said yes" isn\'t ticked, so the driver stays out',
      'Moto-taxi row 6, Terceiro de exemplo: "Said yes" isn\'t ticked, so the driver stays out',
      'Moto-taxi row 7, Quarto de exemplo: "Asked on" isn\'t a date',
      "Moto-taxi row 8, Quinto de exemplo: their Phone can't be read. Write the number with its area code",
      'Moto-taxi row 9, Sexto de exemplo: their Vehicle "bicicleta" isn\'t moto or motorrete',
    ]);
    expect(notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" is read as: cash, pix',
      "Moto-taxi row 10, Sétimo de exemplo: \"WhatsApp\" isn't a tick, so the file says the number isn't on WhatsApp",
      'Moto-taxi row 10, Sétimo de exemplo: "Days and hours" is left out: it can\'t be read. Write it like "Seg a sáb, 7h às 18h30"',
      'Moto-taxi row 10, Sétimo de exemplo: "Starting price" is left out: it can\'t be read. Write it like "R$ 15" or "A partir de R$ 12,50"',
      'Moto-taxi row 10, Sétimo de exemplo: "How to pay" names none of dinheiro, pix or cartão, so it has no payments',
    ]);
    expect(JSON.stringify([left, notes])).not.toMatch(/0{3,}/);
    expect(file.services[1]).toMatchObject({ whatsapp: false, payments: [] });
    expect(file.services[1]).not.toHaveProperty("hours");
    expect(file.services[1]).not.toHaveProperty("priceFrom");
  });

  it('leaves out a "How to pay" that says what there isn\'t, without repeating it', () => {
    const { file, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "How to pay": "Não aceita cartão, nem Pix" }),
      ),
    });
    expect(file.services[0]?.payments).toEqual([]);
    expect(notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" says what there isn\'t, so it has no payments. Write only what there is',
    ]);
  });

  it("leave out a driver whose name holds a number, without showing it", () => {
    const { file, left, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "Driver's name": "Condutor 00000-0001" }),
      ),
    });
    expect(file.services).toEqual([]);
    expect(left).toEqual([
      "Moto-taxi row 4, a number: their name holds a number, so the driver stays out",
    ]);
    expect(notes).toEqual([]);
  });

  // No real line has these numbers: none starts with 0 after its area code,
  // and a mobile's other eight digits never started with 0 either.
  it.each([
    ["91 00000-0001", "+55 91 00000-0001"],
    ["91 90000-0001", "+55 91 90000-0001"],
  ])('reads "%s", 10 or 11 digits without "+", as "%s"', (written, phone) => {
    expect(drivers({ Phone: written })?.phone).toBe(phone);
  });

  it.each([
    ["55 91 00000-0001", "+55 91 00000-0001"],
    ["55 91 90000-0001", "+55 91 90000-0001"],
  ])(
    'reads "%s", 12 or 13 digits without "+" that start with 55, as "%s"',
    (written, phone) => {
      expect(drivers({ Phone: written })?.phone).toBe(phone);
    },
  );

  it.each(["0000-0001", "91 0000-001", "91 0 0000-00001", "91 00 00000-0000"])(
    'leaves out "%s": without "+" it is no Brazilian number',
    (written) => {
      const { file, left } = read({
        "Moto-taxi": table(SERVICE_HEADINGS, driver({ Phone: written })),
      });
      expect(file.services).toEqual([]);
      expect(left).toEqual([
        "Moto-taxi row 4, Condutor de exemplo: their Phone can't be read. Write the number with its area code",
      ]);
    },
  );

  it.each(["091 0000-0001", "0800 000 0001"])(
    'leaves out "%s": without "+" its digits start with 0, so it is no Brazilian number',
    (written) => {
      const { file, left } = read({
        "Moto-taxi": table(SERVICE_HEADINGS, driver({ Phone: written })),
      });
      expect(file.services).toEqual([]);
      expect(left).toEqual([
        "Moto-taxi row 4, Condutor de exemplo: their Phone can't be read. Write the number with its area code",
      ]);
    },
  );

  it.each(["+55 91 00000-0001", "+55 91 90000-0001"])(
    'keeps "%s": 10 or 11 digits after its 55',
    (written) => {
      expect(drivers({ Phone: written })?.phone).toBe(written);
    },
  );

  it.each(["+55 91 0000-001", "+55 91 00 0000-0001", "+55 91 00 00000-0000"])(
    'leaves out "%s": not 10 or 11 digits after its 55',
    (written) => {
      const { file, left } = read({
        "Moto-taxi": table(SERVICE_HEADINGS, driver({ Phone: written })),
      });
      expect(file.services).toEqual([]);
      expect(left).toEqual([
        "Moto-taxi row 4, Condutor de exemplo: their Phone can't be read. Write the number with its area code",
      ]);
    },
  );

  // The first has the "+", the second has only its 55, and the third is a free call.
  it.each(["+55 00 00000-0001", "55 00 00000-0001", "+55 0800 000 0001"])(
    'leaves out "%s": its digits start with 0 after the 55',
    (written) => {
      const { file, left } = read({
        "Moto-taxi": table(SERVICE_HEADINGS, driver({ Phone: written })),
      });
      expect(file.services).toEqual([]);
      expect(left).toEqual([
        "Moto-taxi row 4, Condutor de exemplo: their Phone can't be read. Write the number with its area code",
      ]);
    },
  );

  it("keeps a number with another country's code as written", () => {
    expect(drivers({ Phone: "+00 000 000-0000" })?.phone).toBe(
      "+00 000 000-0000",
    );
  });

  it("leaves out a starting price the site doesn't take, with a note, instead of refusing the file", () => {
    const { file, notes } = read({
      Places: table(PLACE_HEADINGS, place()),
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "Starting price": "R$ 15.000" }),
      ),
    });
    expect(file.services[0]).not.toHaveProperty("priceFrom");
    expect(notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "Starting price" is left out: it is more than the site allows',
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" is read as: cash, pix',
    ]);
    expect(parseCheckedContent(file, "pt-BR")).toMatchObject({ ok: true });
  });

  // No real line has this number: none starts with 0 after its area code.
  it('leaves out a "Where they go" that holds a number, without repeating it', () => {
    const { file, left, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "Where they go": "Ligar antes: 91 00000-0001" }),
      ),
    });
    expect(file.services[0]).not.toHaveProperty("area");
    expect(notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "Where they go" is left out: it holds a number',
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" is read as: cash, pix',
    ]);
    expect(JSON.stringify([left, notes])).not.toMatch(/0{3,}/);
  });

  it('leaves out a "Where they go" longer than the site allows', () => {
    const sheet = (area: string) => ({
      Places: table(PLACE_HEADINGS, place()),
      "Moto-taxi": table(SERVICE_HEADINGS, driver({ "Where they go": area })),
    });
    const paid =
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" is read as: cash, pix';
    const fits = read(sheet("a".repeat(120)));
    expect(fits.file.services[0]?.area).toHaveLength(120);
    expect(fits.notes).toEqual([paid]);
    const long = read(sheet("a".repeat(121)));
    expect(long.file.services[0]).not.toHaveProperty("area");
    expect(long.notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "Where they go" is left out: it is longer than the site allows',
      paid,
    ]);
    // One long text used to make a launch refuse the whole file.
    expect(parseCheckedContent(long.file, "pt-BR")).toMatchObject({ ok: true });
  });

  it("leaves a driver out whose name still has to be confirmed", () => {
    const { file, left, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "Driver's name": "Condutor de exemplo, a confirmar" }),
      ),
    });
    expect(file.services).toEqual([]);
    expect(left).toEqual([
      "Moto-taxi row 4, Condutor de exemplo, a confirmar: their \"Driver's name\" isn't checked yet, so the driver stays out",
    ]);
    expect(notes).toEqual([]);
  });

  it("leaves each of a driver's unchecked texts out, with a note", () => {
    const { file, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({
          "Days and hours": "Seg a sáb, 7h às 18h30, verificar",
          "Where they go": "A ilha toda, confirmar",
          "Starting price": "R$ 15, a confirmar",
          "How to pay": "Pix, pendente",
        }),
      ),
    });
    expect(file.services[0]).toMatchObject({
      slug: "condutor-de-exemplo",
      payments: [],
    });
    for (const field of ["hours", "area", "priceFrom"]) {
      expect(file.services[0]).not.toHaveProperty(field);
    }
    const at = 'Moto-taxi row 4, Condutor de exemplo: "';
    expect(notes).toEqual(
      ["Days and hours", "Where they go", "Starting price", "How to pay"].map(
        (heading) => `${at}${heading}" is left out: it is not checked yet`,
      ),
    );
  });

  it('leaves the "Starting price" of a driver out when it asks something', () => {
    const { file, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "Starting price": "R$ 15?" }),
      ),
    });
    expect(file.services[0]).not.toHaveProperty("priceFrom");
    expect(notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "Starting price" is left out: it is not checked yet',
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" is read as: cash, pix',
    ]);
  });

  it('leaves the "How to pay" of a driver out when it asks something', () => {
    const { file, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "How to pay": "Aceita Pix?" }),
      ),
    });
    expect(file.services[0]).toMatchObject({
      slug: "condutor-de-exemplo",
      payments: [],
    });
    expect(notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" is left out: it is not checked yet',
    ]);
  });

  it('says what "How to pay" is read as, without repeating the cell', () => {
    const { file, notes } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "How to pay": "Dinheiro, cartão ou vale" }),
      ),
    });
    expect(file.services[0]?.payments).toEqual(["cash", "card"]);
    expect(notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" is read as: cash, card',
    ]);
  });

  it('says what "Starting price" is read as when the cell names more than one amount', () => {
    const sheet = (cost: string) => ({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "Starting price": cost, "How to pay": "" }),
      ),
    });
    const several = read(sheet("Vila R$ 20, centro R$ 10,50"));
    expect(several.file.services[0]).toMatchObject({ priceFrom: 10.5 });
    expect(several.notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "Starting price" is read as R$ 10,50',
    ]);
    // One amount is all the site shows, so there is nothing to compare it with.
    const one = read(sheet("A partir de R$ 10,50"));
    expect(one.file.services[0]).toMatchObject({ priceFrom: 10.5 });
    expect(one.notes).toEqual([]);
    // An amount without R$ isn't read, so the one that is read is named.
    const mixed = read(sheet("Mala R$ 5, corrida 20 reais"));
    expect(mixed.file.services[0]).toMatchObject({ priceFrom: 5 });
    expect(mixed.notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "Starting price" is read as R$ 5',
    ]);
  });

  it.each([
    ["Vila R$ 20, centro R$ 10", 10],
    ["Vila R$ 20, centro R$ 10,50", 10.5],
    ["R$ 20 e R$ 20", 20],
    ["R$ 0, R$ 12,50", 12.5],
    ["Centro R$ 15, vila R$ 1.2.3", undefined],
  ])(
    'reads "%s" as the starting price %s, the lowest amount',
    (text, amount) => {
      expect(drivers({ "Starting price": text })?.priceFrom).toBe(amount);
    },
  );
});

describe("photos", () => {
  const photo = (cells: Record<string, string> = {}) => ({
    Place: "Praia de exemplo",
    Status: "Ready",
    "File name": "praia-de-exemplo.jpg",
    "What it shows": "A praia",
    "Author's credit": "Fotógrafa de exemplo",
    "Permission on": "2026-12-19",
    "No recognizable person": "1",
    ...cells,
  });
  const byHand =
    "photos aren't loaded by this command yet: add it to the file by hand (docs/runbooks/launch.md)";

  it("say that a photo a visitor could see has to be added by hand", () => {
    const { file, left } = read({
      Places: table(PLACE_HEADINGS, place()),
      Photos: table(PHOTO_HEADINGS, photo()),
    });
    expect(file.places).toHaveLength(1);
    expect(left).toEqual([`Photos row 4, Praia de exemplo: ${byHand}`]);
  });

  it("say what keeps each other photo out", () => {
    const { left } = read({
      Places: table(PLACE_HEADINGS, place()),
      Photos: table(
        PHOTO_HEADINGS,
        photo({ Status: "Draft" }),
        photo({ "No recognizable person": "0" }),
        photo({ "Permission on": "ontem" }),
        photo({ Place: "Lugar de exemplo" }),
        { Status: "Ready" },
      ),
    });
    expect(left).toEqual([
      "Photos row 4, Praia de exemplo: Draft",
      'Photos row 5, Praia de exemplo: "No recognizable person" isn\'t ticked, so the photo stays out',
      'Photos row 6, Praia de exemplo: "Permission on" isn\'t a date, so the photo stays out',
      "Photos row 7, Lugar de exemplo: no place in the file has this name",
      // Row 8 says Ready and has no Place.
      "Photos row 8: it has no Place",
    ]);
  });

  it("leave out a Ready photo with an error cell, naming the column and the error", () => {
    const { left } = read({
      Places: table(PLACE_HEADINGS, place()),
      Photos: table(
        PHOTO_HEADINGS,
        photo({ "Permission on": "#DIV/0!" }),
        photo({ Place: "#N/A" }),
        photo({ Status: "Draft", "Permission on": "#REF!" }),
      ),
    });
    expect(left).toEqual([
      'Photos row 4, Praia de exemplo: its "Permission on" cell holds the error #DIV/0!',
      'Photos row 5, #N/A: its "Place" cell holds the error #N/A',
      "Photos row 6, Praia de exemplo: Draft",
    ]);
  });
});

describe("values that are easy to misread", () => {
  it("never shows a name that holds a number", () => {
    const number = "+55 91 00000-0003";
    const { left } = read({
      Places: table(PLACE_HEADINGS, place({ Name: number, Type: "viewpoint" })),
      Boats: table(BOAT_HEADINGS, boat({ From: number, Sun: "yes" })),
      Photos: table(PHOTO_HEADINGS, { Place: number, Status: "Draft" }),
    });
    expect(left).toEqual([
      'Places row 4, a number: its Type "viewpoint" isn\'t one of: beach, restaurant, stay, waterfall, trail, culture, attraction, service',
      'Boats row 4, a number: its Sun cell says "yes": tick it with 1 or leave 0',
      "Photos row 4, a number: Draft",
    ]);
  });

  it("leave out a Ready row with an error cell, naming the column and the error", () => {
    const { file, left, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ "Checked on": "#N/A" }),
        // What the Notes say is never read, so an error there stops nothing.
        place({ Name: "Outra praia de exemplo", Notes: "#REF!" }),
      ),
      Boats: table(
        BOAT_HEADINGS,
        boat({ "Departure times": "#DIV/0!" }),
        boat({ Status: "Draft", To: "#VALUE!" }),
      ),
      "Moto-taxi": table(SERVICE_HEADINGS, driver({ Phone: "#NAME?" })),
    });
    expect(file.places.map((row) => row.slug)).toEqual([
      "outra-praia-de-exemplo",
    ]);
    expect([file.boats, file.services]).toEqual([[], []]);
    expect(left).toEqual([
      'Places row 4, Praia de exemplo: its "Checked on" cell holds the error #N/A',
      'Boats row 4, Belém (exemplo): its "Departure times" cell holds the error #DIV/0!',
      "Boats row 5, Belém (exemplo): Draft",
      'Moto-taxi row 4, Condutor de exemplo: its "Phone" cell holds the error #NAME?',
    ]);
    expect(notes).toEqual([]);
  });

  it.each(ERRORS)("reads %s in a Ready row as an error", (error) => {
    const { file, left } = read({
      "Moto-taxi": table(SERVICE_HEADINGS, driver({ "Where they go": error })),
    });
    expect(file.services).toEqual([]);
    expect(left).toEqual([
      `Moto-taxi row 4, Condutor de exemplo: its "Where they go" cell holds the error ${error}`,
    ]);
  });

  it("reads a date with a clock on the last day of 9999", () => {
    const checked = (text: string) =>
      read(
        { Places: table(PLACE_HEADINGS, place({ "Checked on": text })) },
        "9999-12-31",
      ).file.places[0]?.checkedAt;
    expect(checked("2958465.5")).toBe("9999-12-31");
    // The day after is past the end of the calendar a date may have.
    expect(checked("2958466")).toBeUndefined();
  });

  it("never repeats a number pasted into a driver's Status or Vehicle", () => {
    const number = "+55 91 00000-0003";
    const { left } = read({
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ Status: number }),
        driver({ Vehicle: number }),
      ),
    });
    expect(left).toHaveLength(2);
    expect(left.join()).not.toMatch(/0{3,}/);
  });

  it('never repeats a Type, a Location, a "What\'s there", a day cell or an exception that holds a number', () => {
    // No real line has this number: none starts with 0 after its area code.
    const number = "91 00000-0003";
    const { left, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ Type: number }),
        // A location that can't be read is often a pair of long numbers.
        place({ Name: "Pier de exemplo", Location: `-1.24, -48.${number}` }),
        place({
          Name: "Outra praia de exemplo",
          "What's there": `Pedalinhos, ${number}`,
        }),
        place({
          Name: "Mais uma praia de exemplo",
          "What's there": `Bar, ${number}`,
        }),
      ),
      Boats: table(
        BOAT_HEADINGS,
        boat({ Sun: number }),
        boat({ Exceptions: `25 Dec: no boats ${number}` }),
        boat({ Exceptions: `25 Dec: ${number}`, "Valid until": "2027-12-31" }),
        // Its day is wrong too, but what it says of the day can't be read.
        boat({ Exceptions: `25 Dec 2027: no boats ${number}` }),
      ),
    });
    const unreadable =
      'its exception "a number" can\'t be read. Write "25 Dec: no boats" or "25 Dec: 08:00, 10:00"';
    expect(left).toEqual([
      'Places row 4, Praia de exemplo: its Type "a number" isn\'t one of: beach, restaurant, stay, waterfall, trail, culture, attraction, service',
      'Places row 5, Pier de exemplo: its Location can\'t be read. Write it as "lat, lng"',
      'Boats row 4, Belém (exemplo): its Sun cell says "a number": tick it with 1 or leave 0',
      `Boats row 5, Belém (exemplo): ${unreadable}`,
      `Boats row 6, Belém (exemplo): ${unreadable}`,
      `Boats row 7, Belém (exemplo): ${unreadable}`,
    ]);
    expect(notes).toEqual([
      'Places row 6, Outra praia de exemplo: nothing in "What\'s there" is known, so it has no offers: a number',
      'Places row 7, Mais uma praia de exemplo: "What\'s there" is read as: drinks. The cell says: a number',
    ]);
    expect(JSON.stringify([left, notes])).not.toMatch(/0{3,}/);
  });

  it('leaves out a place and a boat whose "Who confirmed it" holds a number, without showing it', () => {
    const who = "Maria de exemplo, 91 00000-0001";
    const { file, left, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ "Who confirmed it": who }),
        place(),
      ),
      Boats: table(BOAT_HEADINGS, boat({ "Who confirmed it": who }), boat()),
    });
    // Each second row takes the slug that the first would have had.
    expect(file.places.map((row) => row.slug)).toEqual(["praia-de-exemplo"]);
    expect(file.boats.map((row) => row.slug)).toEqual([
      "belem-exemplo-cotijuba-exemplo",
    ]);
    expect(left).toEqual([
      'Places row 4, Praia de exemplo: "Who confirmed it" holds a number, so the place stays out',
      'Boats row 4, Belém (exemplo): "Who confirmed it" holds a number, so the boat stays out',
    ]);
    expect(notes).toEqual([]);
    expect(JSON.stringify([file, left, notes])).not.toMatch(/0{3,}/);
  });

  it("keeps a boat's Operator, a place's Description and \"How to get there\" that hold a number, and say so", () => {
    const number = "91 00000-0001";
    const { file, left, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({
          Description: `Ligar para ${number}`,
          "How to get there": `Ligar para ${number}`,
        }),
      ),
      Boats: table(
        BOAT_HEADINGS,
        boat({ Operator: `Lancha de exemplo, ${number}` }),
      ),
    });
    expect(file.places[0]).toMatchObject({
      content: { "pt-BR": { summary: `Ligar para ${number}` } },
      howToGetThere: { "pt-BR": `Ligar para ${number}` },
    });
    expect(file.boats[0]?.operator).toBe(`Lancha de exemplo, ${number}`);
    expect(left).toEqual([]);
    const will =
      '" holds a number that visitors will see, so check that its owner agreed';
    expect(notes).toEqual([
      `Places row 4, Praia de exemplo: "Description${will}`,
      `Places row 4, Praia de exemplo: "How to get there${will}`,
      `Boats row 4, Belém (exemplo): "Operator${will}`,
    ]);
    expect(notes.join()).not.toContain(number);
  });

  it.each([
    "https://wa.me/5591000000001",
    "https://api.whatsapp.com/send?phone=5591000000001",
    "https://www.whatsapp.com/send?phone=5591000000001",
  ])("says that the WhatsApp link %s shows a number", (link) => {
    const { file, notes } = read({
      Places: table(PLACE_HEADINGS, place({ "Page or map link": link })),
      Boats: table(BOAT_HEADINGS, boat({ "Page or map link": link })),
    });
    expect(file.places[0]?.sourceUrl).toBe(link);
    expect(file.boats[0]?.sourceUrl).toBe(link);
    const will =
      '"Page or map link" holds a number that visitors will see, so check that its owner agreed';
    expect(notes).toEqual([
      `Places row 4, Praia de exemplo: ${will}`,
      `Boats row 4, Belém (exemplo): ${will}`,
    ]);
  });

  it("says nothing of the long numbers in a map link", () => {
    const { notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({
          "Page or map link": "https://example.org/@-1.240000,-48.550000",
        }),
      ),
    });
    expect(notes).toEqual([]);
  });

  it("says that a place's Name, or a boat's From or To, shows a number", () => {
    const number = "91 00000-0001";
    const { notes } = read({
      Places: table(PLACE_HEADINGS, place({ Name: `Bar ${number}` })),
      Boats: table(
        BOAT_HEADINGS,
        boat({ From: `Trapiche ${number}`, To: `Porto ${number}` }),
      ),
    });
    const will =
      '" holds a number that visitors will see, so check that its owner agreed';
    expect(notes).toEqual([
      `Places row 4, a number: "Name${will}`,
      `Boats row 4, a number: "From${will}`,
      `Boats row 4, a number: "To${will}`,
    ]);
  });

  it('reads a cell that holds only "?" as not checked yet', () => {
    const { file, left, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ Description: "?" }),
        place({ "How to get there": " ?? " }),
      ),
    });
    expect(file.places).toHaveLength(1);
    expect(file.places[0]).not.toHaveProperty("howToGetThere");
    expect(left).toEqual([
      'Places row 4, Praia de exemplo: its "Description" isn\'t checked yet, so the place stays out',
    ]);
    expect(notes).toEqual([
      'Places row 5, Praia de exemplo: "How to get there" is left out: it is not checked yet',
    ]);
  });

  it.each([
    ["R$ 1.200,50", 1200.5],
    ["R$ 12.50", 12.5],
    ["R$ 1.2.3", undefined],
  ])('reads the price "%s" as %s', (text, amount) => {
    expect(drivers({ "Starting price": text })?.priceFrom).toBe(amount);
  });

  it("reads no hours from a clock without its minutes", () => {
    expect(drivers({ "Days and hours": "Seg, 7: às 19h" })).not.toHaveProperty(
      "hours",
    );
  });

  it("leaves out a boat with an exception outside its dates", () => {
    const { file, left } = read({
      Boats: table(
        BOAT_HEADINGS,
        // An entry with its year, and one with times, have six digits or more.
        boat({ Exceptions: "25 Dec 2027: 08:00, 10:00" }),
      ),
    });
    expect(file.boats).toEqual([]);
    expect(left).toEqual([
      'Boats row 4, Belém (exemplo): its exception "25 Dec 2027: 08:00, 10:00" is outside 2026-12-01 to 2027-03-31',
    ]);
  });

  it("names an exception that isn't a day of the calendar, when it reads as a day and its times", () => {
    const { left } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat({ Exceptions: "31 Apr 2027: no boats" }),
      ),
    });
    expect(left).toEqual([
      'Boats row 4, Belém (exemplo): its exception "31 Apr 2027: no boats" isn\'t a day of the calendar',
    ]);
  });

  it("keeps the departures in the example of an exception with its year", () => {
    const { left } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat({
          Exceptions: "25 Dec: 08:00, 10:00",
          "Valid until": "2027-12-31",
        }),
      ),
    });
    expect(left.join()).toContain('as "25 Dec 2027: 08:00, 10:00"');
  });

  it("names a row whose date is a number too large, and goes on", () => {
    const { file, left } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ "Checked on": "999999999" }),
        place({ Name: "Outra praia de exemplo" }),
      ),
    });
    expect(file.places).toHaveLength(1);
    expect(left).toEqual([
      'Places row 4, Praia de exemplo: "Checked on" isn\'t a date',
    ]);
  });
});

describe("text that still has to be confirmed", () => {
  it.each([
    "confirmar",
    "Confirme",
    "CONFERIR",
    "verificar",
    "Verifique",
    "Pendente",
    "Pendentes",
    "a definir",
  ])('reads the whole word "%s" in a cell that would be published', (word) => {
    const { file, left, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ Description: `Uma praia de exemplo, ${word}.` }),
      ),
      Boats: table(
        BOAT_HEADINGS,
        boat({ Operator: `Barco de exemplo, ${word}` }),
      ),
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "How to pay": `Pix e dinheiro, ${word}` }),
      ),
    });
    expect([file.places, file.boats]).toEqual([[], []]);
    expect(left).toEqual([
      'Places row 4, Praia de exemplo: its "Description" isn\'t checked yet, so the place stays out',
      'Boats row 4, Belém (exemplo): its "Operator" isn\'t checked yet, so the boat stays out',
    ]);
    expect(file.services[0]).toMatchObject({
      slug: "condutor-de-exemplo",
      payments: [],
    });
    expect(notes).toEqual([
      'Moto-taxi row 4, Condutor de exemplo: "How to pay" is left out: it is not checked yet',
    ]);
  });

  it.each(["confirmada", "confirmado", "verificado", "conferencia"])(
    'reads "%s" as another word, so nothing is left out',
    (word) => {
      const { file, left, notes } = read({
        Places: table(
          PLACE_HEADINGS,
          place({ Description: `Uma praia ${word} pela associação.` }),
        ),
      });
      expect(file.places).toHaveLength(1);
      expect([left, notes]).toEqual([[], []]);
    },
  );

  it('reads a "?" in any other cell as nothing that still has to be confirmed', () => {
    const { file, left, notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({
          Description: "Uma praia de exemplo? Sim.",
          "How to get there": "De barco? Sim.",
        }),
      ),
    });
    expect(file.places[0]).toMatchObject({
      howToGetThere: { "pt-BR": "De barco? Sim." },
    });
    expect([left, notes]).toEqual([[], []]);
  });

  it("keeps the note of the Notes as it was, for the words it always had", () => {
    const notes = (Notes: string) =>
      read({ Places: table(PLACE_HEADINGS, place({ Notes })) }).notes;
    expect(notes("Confirmar o preço")).toEqual([
      "Places row 4, Praia de exemplo: its Notes still ask to confirm something",
    ]);
    expect(notes("Preço pendente")).toEqual([]);
  });
});

describe("rows 2 and 3", () => {
  const move = (tab: string, row: number) =>
    `${tab} row ${row}: it says Ready, but data starts at row 4, so move it down`;

  it("are listed when one says Ready, and never used", () => {
    // Row 2 of each tab holds a whole row, and row 3 only a status.
    const places = table(PLACE_HEADINGS, place());
    places.set(2, places.get(4) ?? {});
    places.set(3, { B: "Ready" });
    const boats = table(BOAT_HEADINGS, boat());
    boats.set(2, boats.get(4) ?? {});
    const { file, left, notes } = read({ Places: places, Boats: boats });
    expect(file.places.map((row) => row.slug)).toEqual(["praia-de-exemplo"]);
    expect(file.boats.map((row) => row.slug)).toEqual([
      "belem-exemplo-cotijuba-exemplo",
    ]);
    expect(left).toEqual([
      move("Places", 2),
      move("Places", 3),
      move("Boats", 2),
    ]);
    expect(notes).toEqual([]);
  });

  it("are passed over in silence when they say something else", () => {
    const places = table(PLACE_HEADINGS, place());
    places.set(3, { B: "Draft" });
    expect(read({ Places: places }).left).toEqual([]);
  });
});

describe("a day after today", () => {
  const after = (heading: string) =>
    `"${heading}" (2027-01-01) is after today (${TODAY})`;

  it("keeps out a place, a boat, a driver and a photo, each with the reason", () => {
    const { file, left } = read({
      // Row 5 is the place the photo is of.
      Places: table(
        PLACE_HEADINGS,
        place({ "Checked on": "2027-01-01" }),
        place(),
      ),
      Boats: table(BOAT_HEADINGS, boat({ "Checked on": "2027-01-01" })),
      "Moto-taxi": table(
        SERVICE_HEADINGS,
        driver({ "Asked on": "2027-01-01" }),
      ),
      Photos: table(PHOTO_HEADINGS, {
        Place: "Praia de exemplo",
        Status: "Ready",
        "Permission on": "2027-01-01",
        "No recognizable person": "1",
      }),
    });
    // The place the photo is of stays in: it was checked in time.
    expect(file.places.map((row) => row.slug)).toEqual(["praia-de-exemplo"]);
    expect([file.boats, file.services]).toEqual([[], []]);
    expect(left).toEqual([
      `Places row 4, Praia de exemplo: ${after("Checked on")}`,
      `Boats row 4, Belém (exemplo): ${after("Checked on")}`,
      `Moto-taxi row 4, Condutor de exemplo: ${after("Asked on")}`,
      `Photos row 4, Praia de exemplo: ${after("Permission on")}, so the photo stays out`,
    ]);
  });

  it("takes the day from the test, so a day that is today is fine", () => {
    const { file, left } = read(
      { Places: table(PLACE_HEADINGS, place({ "Checked on": "2027-01-01" })) },
      "2027-01-01",
    );
    expect(file.places).toHaveLength(1);
    expect(left).toEqual([]);
  });

  it("leaves a boat's Valid from and Valid until alone", () => {
    const { file, left } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat({ "Valid from": "2027-06-01", "Valid until": "2027-09-01" }),
      ),
    });
    expect(file.boats[0]).toMatchObject({
      validFrom: "2027-06-01",
      validUntil: "2027-09-01",
    });
    expect(left).toEqual([]);
  });

  it("notes when a boat's Valid until is before today, so the site shows no departures", () => {
    const until = (day: string) =>
      read({
        Boats: table(BOAT_HEADINGS, boat({ "Valid until": day })),
      });
    // The last day still has its departures, so it isn't past.
    const today = until(TODAY);
    expect(today.file.boats).toHaveLength(1);
    expect([today.left, today.notes]).toEqual([[], []]);
    const past = until("2026-12-30");
    expect(past.file.boats[0]).toMatchObject({ validUntil: "2026-12-30" });
    expect(past.left).toEqual([]);
    expect(past.notes).toEqual([
      "Boats row 4, Belém (exemplo): its Valid until (2026-12-30) is before today (2026-12-31), so the site shows no departures",
    ]);
  });

  it("counts today in Belém, whatever this computer's clock says", () => {
    // 02:00 UTC on 1 January is still 23:00 on 31 December in Belém.
    const tabs = {
      Places: table(PLACE_HEADINGS, place({ "Checked on": "2027-01-01" })),
    };
    vi.useFakeTimers({ now: new Date("2027-01-01T02:00:00Z") });
    try {
      expect(read(tabs, null).left).toEqual([
        `Places row 4, Praia de exemplo: ${after("Checked on")}`,
      ]);
      // At 03:00 UTC it is midnight on 1 January in Belém.
      vi.setSystemTime(new Date("2027-01-01T03:00:00Z"));
      expect(read(tabs, null).file.places).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
