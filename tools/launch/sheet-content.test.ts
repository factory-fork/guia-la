// The spreadsheet as the content file. Every name, place and number here is made up.
import { describe, expect, it, vi } from "vitest";

import {
  checkedPlaceSchema,
  parseCheckedContent,
} from "../../packages/contracts/src/checked-content";
import { MAX_PLACE_PHOTOS } from "../../packages/core/src/index";
import { UNREADABLE, contentFromSheet } from "./sheet-content";
import type { PhotoReader } from "./sheet-content";
import { MAX_PHOTO_BYTES } from "./site-content";
import type { Kind, Sheet, Workbook } from "./xlsx";

/** A number as a column's letter: 1 is A and 27 is AA. */
const letter = (number: number): string => {
  const last = String.fromCharCode(65 + ((number - 1) % 26));
  return number > 26 ? letter(Math.floor((number - 1) / 26)) + last : last;
};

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
/** The columns the owner adds to the Photos tab later. */
const MORE_PHOTOS = [...PHOTO_HEADINGS, "License", "Page link"];
/**
 * The columns the owner adds to the Boats tab later. The tab keeps the ones
 * it always had: only the headings are added, from one list to the next.
 */
const PRICES = [
  ...BOAT_HEADINGS,
  "Weekday price",
  "Saturday price",
  "Sunday price",
  "Holiday price",
];
const HOLIDAYS = [...PRICES, "Holidays", "All holidays listed"];
/** Every column a boat may add later. */
const EXTRAS = [...HOLIDAYS, "Boat kind", "Crossing minutes", "How to pay"];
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
 * for the real day, in Belém, with `null`. `photos` is the owner's photos
 * folder, with what a test puts in it by file name, or a stand-in for it.
 */
const read = (
  tabs: Record<string, Sheet> = {},
  today: string | null = TODAY,
  photos: Record<string, Buffer> | ((name: string) => Buffer | undefined) = {},
) => {
  const readPhoto =
    typeof photos === "function" ? photos : (name: string) => photos[name];
  const { content, ...said } = contentFromSheet(
    workbook(tabs),
    today ?? undefined,
    readPhoto,
  );
  return { file: content as File, ...said };
};

// Tiny whole images: what says their size, and how they end.
const bytes = (values: number[]) => Buffer.from(values);

/** A number as 2 or 4 bytes, the big end first ("be") or the little end first ("le"). */
function size(value: number, length: 2 | 4, end: "be" | "le"): Buffer {
  const at = Buffer.alloc(length);
  if (length === 2) {
    if (end === "be") at.writeUInt16BE(value);
    else at.writeUInt16LE(value);
  } else if (end === "be") at.writeUInt32BE(value);
  else at.writeUInt32LE(value);
  return at;
}

/** A JPEG `width` by `height`: what says it is a JFIF file, its frame header, a scan and the end. */
const jpeg = (width: number, height: number) =>
  Buffer.concat([
    bytes([0xff, 0xd8]),
    bytes([0xff, 0xe0, 0, 16]),
    Buffer.from("JFIF\0", "latin1"),
    Buffer.alloc(9),
    bytes([0xff, 0xc0, 0, 17, 8]),
    size(height, 2, "be"),
    size(width, 2, "be"),
    Buffer.alloc(10),
    // The scan, one byte of picture and the end of the image.
    bytes([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0, 0xff, 0xd9]),
  ]);

/** A PNG `width` by `height`: its signature, its header part and its end. */
const png = (width: number, height: number) =>
  Buffer.concat([
    bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    size(13, 4, "be"),
    Buffer.from("IHDR", "latin1"),
    size(width, 4, "be"),
    size(height, 4, "be"),
    bytes([8, 2, 0, 0, 0]),
    Buffer.alloc(4),
    size(0, 4, "be"),
    Buffer.from("IEND", "latin1"),
    Buffer.alloc(4),
  ]);

/** One chunk of a WebP: its four letters, how much it holds, and that. */
const chunk = (type: string, ...data: Buffer[]) => {
  const held = Buffer.concat(data);
  return Buffer.concat([
    Buffer.from(type, "latin1"),
    size(held.length, 4, "le"),
    held,
  ]);
};
const webp = (...chunks: Buffer[]) => {
  const body = Buffer.concat([Buffer.from("WEBP", "latin1"), ...chunks]);
  return Buffer.concat([
    Buffer.from("RIFF", "latin1"),
    size(body.length, 4, "le"),
    body,
  ]);
};

/** A WebP `width` by `height` that loses some detail to be smaller. */
const webpLossy = (width: number, height: number) =>
  webp(
    chunk(
      "VP8 ",
      bytes([0x10, 0x02, 0x00, 0x9d, 0x01, 0x2a]),
      size(width, 2, "le"),
      size(height, 2, "le"),
    ),
  );

/** A WebP `width` by `height` that keeps every colour. Each is written as one less. */
const webpLossless = (width: number, height: number) => {
  // After the 0x2f that says it is this kind: 14 bits of width, then 14 of height.
  const bits = Buffer.alloc(5);
  bits[0] = 0x2f;
  bits.writeUInt32LE((width - 1) | ((height - 1) << 14), 1);
  return webp(chunk("VP8L", bits, Buffer.alloc(2)));
};

/** A WebP `width` by `height` with a longer header, which says more than its picture. */
const webpExtended = (width: number, height: number) => {
  const less = (value: number) =>
    bytes([value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff]);
  return webp(
    chunk("VP8X", Buffer.alloc(4), less(width - 1), less(height - 1)),
    chunk("ICCP", Buffer.from("a made-up profile", "latin1")),
  );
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
      Places: numbered(
        PLACE_HEADINGS,
        "Checked on",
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
        {
          Places: numbered(
            PLACE_HEADINGS,
            "Checked on",
            place({ "Checked on": text }),
          ),
        },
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

  // The owner adds the Tips column later: a tab without it works as before.
  const TIPS = [...PLACE_HEADINGS, "Tips"];

  it('read "Tips" as a place\'s tips, and leave out one with a phone number', () => {
    const { file, left, notes } = read({
      Places: table(
        TIPS,
        place({ Tips: " Leve água e protetor solar. " }),
        place({
          Name: "Pier de exemplo",
          Type: "service",
          Tips: "Ligar antes: 91 00000-0001",
        }),
      ),
    });
    expect(file.places.map((row) => row.tips)).toEqual([
      { "pt-BR": "Leve água e protetor solar." },
      undefined,
    ]);
    expect(left).toEqual([]);
    expect(notes).toEqual([
      'Places row 5, Pier de exemplo: "Tips" is left out: it holds what looks like a phone number. Write it without the number',
    ]);
    expect(notes.join()).not.toContain("00000");
    expect(parseCheckedContent(file, "pt-BR")).toMatchObject({ ok: true });
  });

  it('leave out "Tips" that still have to be checked, with a note', () => {
    const { file, notes } = read({
      Places: table(
        TIPS,
        place({
          Tips: "Leve água, horário a confirmar",
          "How to get there": "De barco, pendente",
        }),
      ),
    });
    expect(file.places[0]).not.toHaveProperty("tips");
    expect(file.places[0]).not.toHaveProperty("howToGetThere");
    expect(notes).toEqual([
      'Places row 4, Praia de exemplo: "How to get there" is left out: it is not checked yet',
      'Places row 4, Praia de exemplo: "Tips" is left out: it is not checked yet',
    ]);
  });

  it.each(["Tips", "How to get there"])(
    'leaves out "%s" that holds only a character that shows nothing, with a note, so a launch still takes the file',
    (heading) => {
      // A zero-width space: trim() keeps it, and a launch refuses it as blank.
      const { file, notes } = read({
        Places: table(TIPS, place({ [heading]: "\u200b" })),
      });
      expect(file.places[0]).not.toHaveProperty(
        heading === "Tips" ? "tips" : "howToGetThere",
      );
      expect(notes).toEqual([
        `Places row 4, Praia de exemplo: "${heading}" is left out: it holds only characters that show nothing`,
      ]);
      expect(parseCheckedContent(file, "pt-BR")).toMatchObject({ ok: true });
    },
  );

  it('leave out a Ready place with an error in its "Tips" cell, naming the column and the error', () => {
    const { file, left } = read({
      Places: table(TIPS, place({ Tips: "#REF!" })),
    });
    expect(file.places).toEqual([]);
    expect(left).toEqual([
      'Places row 4, Praia de exemplo: its "Tips" cell holds the error #REF!',
    ]);
  });

  it("reads no Tips from a tab that has no such column, and says nothing of their text", () => {
    // What sits under a heading the tab doesn't have is never looked at. Here
    // that is a column with no heading at all, which is named for that alone.
    const { file, left, notes } = read({
      Places: table(PLACE_HEADINGS, place({ Tips: "Leve água, a confirmar" })),
    });
    expect(file.places[0]).not.toHaveProperty("tips");
    expect(left).toEqual([]);
    expect(notes).toEqual([
      "Places: the column Tips has no heading in row 1, so nothing in it is used. Write its heading there",
    ]);
    // Their text isn't repeated, and nothing is said of its not being checked.
    expect(notes.join()).not.toMatch(/Leve água|checked yet/);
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

  it('reads a "Departure times" cell that holds one time as a sheet stores it in a number cell', () => {
    const departures = (written: string) =>
      read({
        Boats: typed(
          table(BOAT_HEADINGS, boat({ "Departure times": written })),
          { [at4(BOAT_HEADINGS, "Departure times")]: "number" },
        ),
      }).file.boats[0]?.departures;
    // A part of a day: 0.2916666666666667 of it is 07:00.
    expect(departures("0.2916666666666667")).toEqual(["07:00"]);
    expect(departures("0.5")).toEqual(["12:00"]);
    expect(departures("0.7125")).toEqual(["17:06"]);
    expect(departures("0.9993055555555556")).toEqual(["23:59"]);
    // A whole day or more is no time of day.
    expect(departures("1")).toBeUndefined();
    expect(departures("1.5")).toBeUndefined();
  });

  // The owner adds these columns later: a tab without them works as before.
  describe("the columns the owner adds later", () => {
    /** The first boat of a tab with `headings`, read on TODAY. */
    const one = (headings: string[], cells: Record<string, string> = {}) =>
      read({
        Boats: headings.includes("Holidays")
          ? numbered(headings, "Holidays", boat(cells))
          : table(headings, boat(cells)),
      }).file.boats[0];
    const at = "Boats row 4, Belém (exemplo): ";
    const fares = (rates: Record<string, number>) => ({
      rates,
      source: "Associação de exemplo",
      checkedAt: "2026-12-20",
      validUntil: "2027-03-31",
    });
    /** How a "Weekday price" of "14" is noted. */
    const READ_14 = `${at}"Weekday price" is read as R$ 14,00`;
    const NO_SAILING_PRICE =
      'the site shows its price list, but the sailings on days not in "Holidays" show no price of their own until every holiday is listed and "All holidays listed" is ticked';

    it.each([
      ["R$ 14,00", 1400],
      ["R$14", 1400],
      ["14,00", 1400],
      ["14", 1400],
      ["14,5", 1450],
      // What a number cell holds.
      ["14.5", 1450],
      ["R$ 1,07", 107],
    ])(
      'reads "%s" as %s centavos, with who confirmed it, when and until when',
      (written, centavos) => {
        expect(one(PRICES, { "Weekday price": written })?.fares).toEqual(
          fares({ weekday: centavos }),
        );
      },
    );

    it("keep only the prices that are filled in, and write no fares without one", () => {
      expect(
        one(PRICES, {
          "Saturday price": "15",
          "Sunday price": "R$ 16,00",
          "Holiday price": "20",
        })?.fares,
      ).toEqual(fares({ saturday: 1500, sunday: 1600, holiday: 2000 }));
      // The cells are empty, or the tab has none of the columns.
      expect(one(PRICES)).not.toHaveProperty("fares");
      expect(one(BOAT_HEADINGS, { "Weekday price": "14" })).not.toHaveProperty(
        "fares",
      );
    });

    it.each([
      ["R$ 14,00 e R$ 20,00", "two amounts"],
      ["R$ 1.200", "a thousands separator"],
      ["14,333", "a third of a cent"],
      ["grátis", "a word"],
      ["14 reais", "a word after the amount"],
      ["0", "zero"],
      ["R$ 0,00", "zero after R$"],
      ["0.0", "zero as a number cell"],
      ["-5", "below zero"],
      ["US$ 14", "another currency"],
      // No real line has this number: none starts with 0 after its area code.
      ["91 00000-0001", "a phone number"],
    ])(
      'leaves out a price of "%s" (%s) with a note, and keeps the boat and its other prices',
      (written) => {
        const { file, left, notes } = read({
          Boats: table(
            HOLIDAYS,
            boat({
              "Weekday price": written,
              "Saturday price": "15",
              Holidays: "25 Dec",
              "All holidays listed": "1",
            }),
          ),
        });
        expect(file.boats[0]?.fares).toEqual({
          ...fares({ saturday: 1500 }),
          holidayDates: ["2026-12-25"],
          holidayCoverage: { from: "2026-12-01", until: "2027-03-31" },
        });
        expect(left).toEqual([]);
        expect(notes).toEqual([
          `${at}"Weekday price" is left out: it isn't one amount above zero. Write it like "R$ 14,00", "14,00" or 14.5`,
          `${at}"Saturday price" is read as R$ 15,00`,
        ]);
        expect(notes.join()).not.toContain("00000");
      },
    );

    it.each(["R$ 14,00, a confirmar", "14, pendente", "?"])(
      'leaves out a price that still has to be checked: "%s"',
      (written) => {
        const { file, notes } = read({
          Boats: table(
            HOLIDAYS,
            boat({
              "Weekday price": written,
              Holidays: "25 Dec",
              "All holidays listed": "1",
            }),
          ),
        });
        expect(file.boats[0]).not.toHaveProperty("fares");
        expect(notes).toEqual([
          `${at}"Weekday price" is left out: it is not checked yet`,
          // The holidays and the tick are filled, with no price to use them.
          `${at}"Holidays" and "All holidays listed" aren't used, because the file has no price for this boat`,
        ]);
      },
    );

    it.each([
      ["25 Dec", "2026-12-25"],
      ["25 DEZ", "2026-12-25"],
      ["1 janeiro", "2027-01-01"],
      ["25 Dec 2026", "2026-12-25"],
      ["2026-12-25", "2026-12-25"],
      ["46381", "2026-12-25"],
      // A date cell with a clock on it.
      ["46381.5", "2026-12-25"],
    ])('reads "%s" as the holiday %s', (written, day) => {
      expect(
        one(HOLIDAYS, { "Weekday price": "14", Holidays: written })?.fares
          ?.holidayDates,
      ).toEqual([day]);
    });

    it("read the holidays sorted and once each, in the year that falls inside the timetable's dates", () => {
      expect(
        one(HOLIDAYS, {
          "Weekday price": "14",
          Holidays: "25 Dec 2026\n1 Jan; 2026-12-25, 2027-01-01",
        })?.fares,
      ).toEqual({
        ...fares({ weekday: 1400 }),
        holidayDates: ["2026-12-25", "2027-01-01"],
      });
    });

    const unreadable = (entry: string) =>
      `its holiday "${entry}" can't be read. Write "25 Dec", "25 Dec 2026" or 2026-12-25`;
    it.each([
      ["Natal", unreadable("Natal")],
      ["25/12", unreadable("25/12")],
      ["29 Feb", 'its holiday "29 Feb" is outside 2026-12-01 to 2027-03-31'],
      ["31 Apr 2027", 'its holiday "31 Apr 2027" isn\'t a day of the calendar'],
      ["2027-02-29", 'its holiday "2027-02-29" isn\'t a day of the calendar'],
      [
        "25 Dec 2027",
        'its holiday "25 Dec 2027" is outside 2026-12-01 to 2027-03-31',
      ],
      // A date cell from before the timetable: 46023 is 2026-01-01.
      ["46023", 'its holiday "46023" is outside 2026-12-01 to 2027-03-31'],
      // A number of six digits that reads as a day, far from the timetable.
      ["912345", 'its holiday "a number" is outside 2026-12-01 to 2027-03-31'],
      // No real line has this number: none starts with 0 after its area code.
      ["91 00000-0001", unreadable("a number")],
      ["5591000000001", unreadable("a number")],
    ])(
      'leaves out the holidays and the coverage of a boat when one is "%s", with a note',
      (written, reason) => {
        const { file, left, notes } = read({
          Boats: numbered(
            HOLIDAYS,
            "Holidays",
            boat({
              "Weekday price": "14",
              "Holiday price": "20",
              Holidays: written,
              "All holidays listed": "1",
            }),
          ),
        });
        // The prices stay: the site shows the list.
        expect(file.boats[0]?.fares).toEqual(
          fares({ weekday: 1400, holiday: 2000 }),
        );
        expect(left).toEqual([]);
        expect(notes).toEqual([
          `${at}"Weekday price" is read as R$ 14,00; "Holiday price" is read as R$ 20,00`,
          `${at}${reason}`,
          `${at}${NO_SAILING_PRICE}`,
        ]);
        expect(notes.join()).not.toContain("00000");
      },
    );

    it("asks for the year of a holiday that falls in two years of the timetable", () => {
      const { file, notes } = read({
        Boats: table(
          HOLIDAYS,
          boat({
            "Weekday price": "14",
            Holidays: "25 Dec; 1 Jan",
            "Valid until": "2027-12-31",
          }),
        ),
      });
      // Its Valid until is the one the fares run out on.
      expect(file.boats[0]?.fares).toEqual({
        ...fares({ weekday: 1400 }),
        validUntil: "2027-12-31",
      });
      expect(notes).toEqual([
        READ_14,
        `${at}its holiday "25 Dec" is in two years from 2026-12-01 to 2027-12-31. Write the year, as "25 Dec 2027"`,
        `${at}${NO_SAILING_PRICE}`,
      ]);
    });

    const withPrices = (cells: Record<string, string>) =>
      one(HOLIDAYS, {
        "Weekday price": "14",
        Holidays: "25 Dec",
        ...cells,
      })?.fares;

    it('adds the coverage only when "All holidays listed" is ticked and a holiday is read', () => {
      expect(withPrices({ "All holidays listed": "1" })).toEqual({
        ...fares({ weekday: 1400 }),
        holidayDates: ["2026-12-25"],
        holidayCoverage: { from: "2026-12-01", until: "2027-03-31" },
      });
      // Not ticked, ticked with a zero, or ticked when no holiday is read.
      for (const cells of [
        {},
        { "All holidays listed": "0" },
        { "All holidays listed": "1", Holidays: "" },
        { "All holidays listed": "1", Holidays: "Natal" },
      ]) {
        expect(withPrices(cells)).not.toHaveProperty("holidayCoverage");
      }
    });

    it('reads "All holidays listed" as ticked only by a 1, and says what else it says', () => {
      const { file, notes } = read({
        Boats: table(
          HOLIDAYS,
          boat({
            "Weekday price": "14",
            Holidays: "25 Dec",
            "All holidays listed": "yes",
          }),
        ),
      });
      expect(file.boats[0]?.fares).not.toHaveProperty("holidayCoverage");
      expect(notes).toEqual([
        `${at}"All holidays listed" says "yes": tick it with 1 or leave it empty`,
        READ_14,
        `${at}${NO_SAILING_PRICE}`,
      ]);
    });

    it("says when the site shows the price list but no price on each sailing", () => {
      const notes = (cells: Record<string, string>) =>
        read({ Boats: table(HOLIDAYS, boat(cells)) }).notes;
      // With a holiday and the tick the site can price each sailing.
      expect(
        notes({
          "Weekday price": "14",
          Holidays: "25 Dec",
          "All holidays listed": "1",
        }),
      ).toEqual([READ_14]);
      // No holidays, no tick, or neither.
      expect(notes({ "Weekday price": "14" })).toEqual([
        READ_14,
        `${at}${NO_SAILING_PRICE}`,
      ]);
      expect(notes({ "Weekday price": "14", Holidays: "25 Dec" })).toEqual([
        READ_14,
        `${at}${NO_SAILING_PRICE}`,
      ]);
      expect(
        notes({ "Weekday price": "14", "All holidays listed": "1" }),
      ).toEqual([READ_14, `${at}${NO_SAILING_PRICE}`]);
      // Without a price there is no price list: only that the holidays aren't used.
      expect(notes({ Holidays: "25 Dec" })).toEqual([
        `${at}"Holidays" and "All holidays listed" aren't used, because the file has no price for this boat`,
      ]);
    });

    it("leaves the prices out when the timetable ends before the day it was checked", () => {
      // The contract refuses a fare that expires before it was checked.
      const { file, notes } = read(
        {
          Boats: table(
            PRICES,
            boat({ "Weekday price": "14", "Checked on": "2027-04-01" }),
          ),
        },
        "2027-04-02",
      );
      expect(file.boats[0]).not.toHaveProperty("fares");
      expect(notes).toEqual([
        `${at}its Valid until (2027-03-31) is before today (2027-04-02), so the site shows no departures`,
        `${at}its prices are left out: its Valid until (2027-03-31) is before its Checked on (2027-04-01)`,
      ]);
    });

    it.each([
      ["regular", "regular"],
      ["Regular", "regular"],
      ["normal", "regular"],
      ["Normal", "regular"],
      ["fast", "fast"],
      ["rápido", "fast"],
      ["Rapida", "fast"],
      [" RÁPIDA ", "fast"],
    ])('reads "%s" as a %s boat', (written, kind) => {
      expect(one(EXTRAS, { "Boat kind": written })?.kind).toBe(kind);
    });

    it.each(["lancha", "fast boat", "0"])(
      'leaves out a "Boat kind" of "%s", with a note',
      (written) => {
        const { file, notes } = read({
          Boats: table(EXTRAS, boat({ "Boat kind": written })),
        });
        expect(file.boats[0]).not.toHaveProperty("kind");
        expect(notes).toEqual([
          `${at}"Boat kind" is left out: "${written}" isn't regular or fast`,
        ]);
      },
    );

    it("leaves out a boat kind that still has to be checked, with a note", () => {
      const { file, notes } = read({
        Boats: table(EXTRAS, boat({ "Boat kind": "rápido, a confirmar" })),
      });
      expect(file.boats[0]).not.toHaveProperty("kind");
      expect(notes).toEqual([
        `${at}"Boat kind" is left out: it is not checked yet`,
      ]);
    });

    it.each([
      ["45", 45],
      ["045", 45],
    ])('reads "%s" as %s minutes of crossing', (written, minutes) => {
      expect(
        one(EXTRAS, { "Crossing minutes": written })?.crossingMinutes,
      ).toBe(minutes);
    });

    it.each(["0", "-5", "45.5", "45 min", "99999999999999999999"])(
      'leaves out "%s" as a crossing time, with a note',
      (written) => {
        const { file, notes } = read({
          Boats: table(EXTRAS, boat({ "Crossing minutes": written })),
        });
        expect(file.boats[0]).not.toHaveProperty("crossingMinutes");
        expect(notes).toEqual([
          `${at}"Crossing minutes" is left out: it isn't a whole number of minutes above zero. Write it like 45`,
        ]);
        expect(notes.join()).not.toContain("99999999");
      },
    );

    it.each([
      ["Dinheiro e Pix", ["cash", "pix"], '"How to pay" is read as: cash, pix'],
      [
        "Dinheiro, cartão ou vale",
        ["cash", "card"],
        '"How to pay" is read as: cash, card',
      ],
      [
        "Não aceita cartão, nem Pix",
        undefined,
        '"How to pay" says what there isn\'t, so it has no payments. Write only what there is',
      ],
      [
        "Vale transporte",
        undefined,
        '"How to pay" names none of dinheiro, pix or cartão, so it has no payments',
      ],
      [
        "Pix, pendente",
        undefined,
        '"How to pay" is left out: it is not checked yet',
      ],
      [
        "Aceita Pix?",
        undefined,
        '"How to pay" is left out: it is not checked yet',
      ],
      ["", undefined, undefined],
    ])(
      'reads a boat\'s "How to pay" of "%s" as the drivers\' column is read',
      (written, payments, note) => {
        const { file, left, notes } = read({
          Boats: table(EXTRAS, boat({ "How to pay": written })),
        });
        // What can't be read is left out; the boat stays.
        expect(file.boats[0]).toMatchObject({
          slug: "belem-exemplo-cotijuba-exemplo",
        });
        if (payments) expect(file.boats[0]?.payments).toEqual(payments);
        else expect(file.boats[0]).not.toHaveProperty("payments");
        expect(left).toEqual([]);
        expect(notes).toEqual(note ? [`${at}${note}`] : []);
      },
    );

    it("leaves out a Ready boat with an error in one of these cells, naming the column and the error", () => {
      const { file, left } = read({
        Boats: table(HOLIDAYS, boat({ "Saturday price": "#VALUE!" })),
      });
      expect(file.boats).toEqual([]);
      expect(left).toEqual([
        `${at}its "Saturday price" cell holds the error #VALUE!`,
      ]);
    });

    it("writes a boat with every one of them as a file a launch accepts", () => {
      const { file, left, notes } = read({
        // A file needs a place.
        Places: table(PLACE_HEADINGS, place()),
        Boats: table(
          EXTRAS,
          boat({
            "Weekday price": "R$ 14,00",
            "Saturday price": "15",
            "Sunday price": "16,50",
            "Holiday price": "20",
            Holidays: "25 Dec 2026; 1 Jan",
            "All holidays listed": "1",
            "Boat kind": "rápido",
            "Crossing minutes": "45",
            "How to pay": "Dinheiro e Pix",
          }),
        ),
      });
      expect(file.boats[0]).toEqual({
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
        kind: "fast",
        crossingMinutes: 45,
        payments: ["cash", "pix"],
        fares: {
          rates: { weekday: 1400, saturday: 1500, sunday: 1650, holiday: 2000 },
          source: "Associação de exemplo",
          checkedAt: "2026-12-20",
          validUntil: "2027-03-31",
          holidayDates: ["2026-12-25", "2027-01-01"],
          holidayCoverage: { from: "2026-12-01", until: "2027-03-31" },
        },
      });
      // As for a driver, the note says what "How to pay" was read as.
      expect(left).toEqual([]);
      expect(notes).toEqual([
        `${at}"Crossing minutes" is read as 45 minutes`,
        `${at}"How to pay" is read as: cash, pix`,
        `${at}"Weekday price" is read as R$ 14,00; "Saturday price" is read as R$ 15,00; "Sunday price" is read as R$ 16,50; "Holiday price" is read as R$ 20,00`,
      ]);
      expect(parseCheckedContent(file, "pt-BR")).toMatchObject({ ok: true });
    });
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
  const at = "Photos row 4, Praia de exemplo: ";
  /** The place and the Ready photo of it, in a spreadsheet. */
  const sheet = (cells: Record<string, string> = {}) => ({
    Places: table(PLACE_HEADINGS, place()),
    Photos: table(PHOTO_HEADINGS, photo(cells)),
  });
  const beach = jpeg(640, 480);
  /** What the file says of the photo above. */
  const loaded = {
    file: "praia-de-exemplo-1.jpg",
    width: 640,
    height: 480,
    alt: { "pt-BR": "A praia" },
    credit: "Fotógrafa de exemplo",
    license: "Direitos reservados",
    checkedAt: "2026-12-19",
    permissionOn: "2026-12-19",
  };

  it("load a photo a visitor could see, from the owner's file and under a clean name", () => {
    const { file, left, notes, copies } = read(sheet(), TODAY, {
      "praia-de-exemplo.jpg": beach,
    });
    expect(file.places[0]?.photos).toEqual([loaded]);
    // The bytes that were checked are what is written under the clean name,
    // never a file read again: the owner's file may have changed by then.
    expect(copies).toEqual([{ file: "praia-de-exemplo-1.jpg", bytes: beach }]);
    expect([left, notes]).toEqual([[], []]);
    expect(parseCheckedContent(file, "pt-BR")).toMatchObject({ ok: true });
  });

  it("loads no photo when it isn't given the photos folder", () => {
    const { left, copies } = contentFromSheet(workbook(sheet()));
    expect(copies).toEqual([]);
    expect(left).toEqual([
      `${at}there's no file named "praia-de-exemplo.jpg" in the folder photos beside the content file, so the photo stays out. Put it there`,
    ]);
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

  it("leaves out a Ready photo with an error in a column added later, naming the column and the error", () => {
    const { left } = read({
      Places: table(PLACE_HEADINGS, place()),
      Photos: table(
        MORE_PHOTOS,
        photo({ "What it shows": "#NAME?" }),
        photo({ "Author's credit": "#REF!" }),
        photo({ License: "#VALUE!" }),
        photo({ "Page link": "#N/A" }),
      ),
    });
    expect(left).toEqual([
      `${at}its "What it shows" cell holds the error #NAME?`,
      'Photos row 5, Praia de exemplo: its "Author\'s credit" cell holds the error #REF!',
      'Photos row 6, Praia de exemplo: its "License" cell holds the error #VALUE!',
      'Photos row 7, Praia de exemplo: its "Page link" cell holds the error #N/A',
    ]);
  });

  it.each([
    ["praia.jpg", jpeg(3000, 2000), 3000, 2000, "praia-de-exemplo-1.jpg"],
    // The ending of the clean name is in lower case.
    ["PRAIA.JPG", jpeg(640, 480), 640, 480, "praia-de-exemplo-1.jpg"],
    ["praia.jpeg", jpeg(101, 57), 101, 57, "praia-de-exemplo-1.jpeg"],
    ["praia.png", png(800, 600), 800, 600, "praia-de-exemplo-1.png"],
    ["praia.webp", webpLossy(300, 150), 300, 150, "praia-de-exemplo-1.webp"],
    [
      "praia.webp",
      webpLossless(1234, 777),
      1234,
      777,
      "praia-de-exemplo-1.webp",
    ],
    [
      "praia.webp",
      webpExtended(1920, 1081),
      1920,
      1081,
      "praia-de-exemplo-1.webp",
    ],
  ])(
    'reads the width and height of "%s" from the start of the file',
    (fileName, image, width, height, file) => {
      const { file: content } = read(sheet({ "File name": fileName }), TODAY, {
        [fileName]: image,
      });
      expect(content.places[0]?.photos?.[0]).toMatchObject({
        file,
        width,
        height,
      });
    },
  );

  it("leaves out a photo whose file isn't in the photos folder, and says where it goes", () => {
    const { file, left, copies } = read(sheet());
    expect(file.places[0]).not.toHaveProperty("photos");
    expect(copies).toEqual([]);
    expect(left).toEqual([
      `${at}there's no file named "praia-de-exemplo.jpg" in the folder photos beside the content file, so the photo stays out. Put it there`,
    ]);
  });

  it("never shows a number in the name of a photo's file", () => {
    // No real line has this number: none starts with 0 after its area code.
    const { left } = read(sheet({ "File name": "91 00000-0001.jpg" }));
    expect(left).toEqual([
      `${at}the file its "File name" names isn't in the folder photos beside the content file, so the photo stays out. Put it there`,
    ]);
  });

  it.each(["", " "])(
    'leaves out a photo whose "File name" is "%s"',
    (fileName) => {
      const { file, left } = read(sheet({ "File name": fileName }), TODAY, {
        "praia-de-exemplo.jpg": beach,
      });
      expect(file.places[0]).not.toHaveProperty("photos");
      expect(left).toEqual([
        `${at}its "File name" is empty, so the photo stays out. Write there the name of the photo's file, which goes in the folder photos beside the content file`,
      ]);
    },
  );

  it.each([
    "fotos/praia.jpg",
    "fotos\\praia.jpg",
    "../praia.jpg",
    "praia..jpg",
  ])('refuses a "File name" of "%s", without reading any file', (fileName) => {
    const readPhoto = vi.fn(() => beach);
    const { file, left } = read(
      sheet({ "File name": fileName }),
      TODAY,
      readPhoto,
    );
    expect(file.places[0]).not.toHaveProperty("photos");
    expect(readPhoto).not.toHaveBeenCalled();
    expect(left).toEqual([
      `${at}its "File name" "${fileName}" isn't a plain file name, so the photo stays out. Write only the file's name`,
    ]);
  });

  it.each(["praia.heic", "praia.gif", "praia"])(
    'leaves out a photo whose file is "%s", which the site doesn\'t show, without reading it',
    (fileName) => {
      const readPhoto = vi.fn(() => beach);
      const { file, left } = read(
        sheet({ "File name": fileName }),
        TODAY,
        readPhoto,
      );
      expect(file.places[0]).not.toHaveProperty("photos");
      expect(readPhoto).not.toHaveBeenCalled();
      expect(left).toEqual([
        `${at}its "File name" "${fileName}" isn't a JPEG, PNG or WebP, so the photo stays out. Save the photo as one of those`,
      ]);
    },
  );

  // The same checks the site build makes of a photo, each with how to fix it.
  it.each([
    [
      "a PNG named as a JPEG",
      () => png(640, 480),
      "isn't a .jpg image",
      "Save it again as that kind of image, or give the file the name of what it is",
    ],
    [
      "camera data",
      () => Buffer.concat([beach, Buffer.from("Exif\0\0", "latin1")]),
      "still holds camera data, which can say where and when it was taken",
      "Save a copy without it",
    ],
    [
      "more than the site takes",
      () => Buffer.concat([beach, Buffer.alloc(MAX_PHOTO_BYTES)]),
      "has 501 KB",
      "Save a smaller copy, up to 500 KB",
    ],
  ])(
    "leaves out a photo with %s, saying how to fix it",
    (_what, image, wrong, fix) => {
      const { file, left, copies } = read(sheet(), TODAY, {
        "praia-de-exemplo.jpg": image(),
      });
      expect(file.places[0]).not.toHaveProperty("photos");
      expect(copies).toEqual([]);
      expect(left).toEqual([
        `${at}its file "praia-de-exemplo.jpg" ${wrong}, so the photo stays out. ${fix}`,
      ]);
    },
  );

  it("takes a photo of exactly the weight the site allows", () => {
    const full = Buffer.concat([
      beach,
      Buffer.alloc(MAX_PHOTO_BYTES - beach.length),
    ]);
    const { file, left } = read(sheet(), TODAY, {
      "praia-de-exemplo.jpg": full,
    });
    expect(file.places[0]?.photos?.[0]).toMatchObject({
      width: 640,
      height: 480,
    });
    expect(left).toEqual([]);
  });

  // Each file is named after the kind of image it is: that check comes first.
  it.each([
    [
      "a JPEG with no frame header",
      "praia.jpg",
      () =>
        Buffer.concat([
          bytes([0xff, 0xd8, 0xff]),
          Buffer.from("JPEG", "latin1"),
        ]),
    ],
    // A size of zero is no size a browser can show.
    ["a JPEG that says it is 0 wide", "praia.jpg", () => jpeg(0, 480)],
    ["a PNG that says it is 0 wide", "praia.png", () => png(0, 480)],
    [
      "a WebP with no picture in its first chunk",
      "praia.webp",
      () => webp(chunk("ICCP", Buffer.from("a made-up profile", "latin1"))),
    ],
  ])(
    "leaves out %s: its width and height can't be read",
    (_what, fileName, image) => {
      const { file, left, copies } = read(
        sheet({ "File name": fileName }),
        TODAY,
        {
          [fileName]: image(),
        },
      );
      expect(file.places[0]).not.toHaveProperty("photos");
      expect(copies).toEqual([]);
      expect(left).toEqual([
        `${at}its file "${fileName}" has no width and height that can be read, so the photo stays out. Save it again as a JPEG, PNG or WebP`,
      ]);
    },
  );

  it.each([
    ["What it shows", "", `"What it shows" is empty, so the photo stays out`],
    [
      "What it shows",
      "A praia, a confirmar",
      `its "What it shows" isn't checked yet, so the photo stays out`,
    ],
    [
      "What it shows",
      "Praia, ligar para 91 00000-0001",
      `"What it shows" holds a number, so the photo stays out`,
    ],
    [
      "Author's credit",
      " ",
      `"Author's credit" is empty, so the photo stays out`,
    ],
    [
      "Author's credit",
      "Fotógrafa de exemplo, pendente",
      `its "Author's credit" isn't checked yet, so the photo stays out`,
    ],
    [
      "Author's credit",
      "Maria de exemplo, 91 00000-0001",
      `"Author's credit" holds a number, so the photo stays out`,
    ],
  ])('leaves out a photo whose "%s" says "%s"', (heading, text, reason) => {
    const { file, left, copies } = read(sheet({ [heading]: text }), TODAY, {
      "praia-de-exemplo.jpg": beach,
    });
    expect(file.places[0]).not.toHaveProperty("photos");
    expect(copies).toEqual([]);
    expect(left).toEqual([`${at}${reason}`]);
    expect(left.join()).not.toMatch(/0{3,}/);
  });

  it("takes the photo's License and Page link, and says when the link isn't one", () => {
    const taken = (cells: Record<string, string>, headings = MORE_PHOTOS) =>
      read(
        {
          Places: table(PLACE_HEADINGS, place()),
          Photos: table(headings, photo(cells)),
        },
        TODAY,
        { "praia-de-exemplo.jpg": beach },
      );
    const both = taken({
      License: "CC BY 4.0",
      "Page link": "https://example.org/foto",
    });
    expect(both.file.places[0]?.photos?.[0]).toEqual({
      ...loaded,
      license: "CC BY 4.0",
      sourceUrl: "https://example.org/foto",
    });
    expect([both.left, both.notes]).toEqual([[], []]);
    // An empty License, or no such column, keeps the rights reserved.
    expect(taken({ License: " " }).file.places[0]?.photos?.[0]).toEqual(loaded);
    // A link that isn't http or https is left out with a note; an empty one says nothing.
    const notALink = taken({ "Page link": "example.org/foto" });
    expect(notALink.file.places[0]?.photos?.[0]).toEqual(loaded);
    expect(notALink.notes).toEqual([
      `${at}its "Page link" "example.org/foto" isn't an http or https link, so the photo has no link in the file`,
    ]);
    expect(taken({ "Page link": "" }).notes).toEqual([]);
  });

  it("keeps at most the photos a place shows, in the order of its rows", () => {
    const oneMore = Array.from(
      { length: MAX_PLACE_PHOTOS + 1 },
      (_, n) => n + 1,
    );
    const { file, left, copies } = read(
      {
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(
          PHOTO_HEADINGS,
          ...oneMore.map((n) =>
            photo({
              "File name": `praia${n}.jpg`,
              "What it shows": `A foto ${n}`,
            }),
          ),
        ),
      },
      TODAY,
      Object.fromEntries(oneMore.map((n) => [`praia${n}.jpg`, jpeg(n, 2)])),
    );
    expect(file.places[0]?.photos?.map((row) => [row.file, row.width])).toEqual(
      oneMore.slice(0, -1).map((n) => [`praia-de-exemplo-${n}.jpg`, n]),
    );
    expect(copies).toHaveLength(MAX_PLACE_PHOTOS);
    expect(left).toEqual([
      `Photos row ${4 + MAX_PLACE_PHOTOS}, Praia de exemplo: this place already has ${MAX_PLACE_PHOTOS} photos, the most the site shows, so the photo stays out`,
    ]);
  });

  it("gives each photo its own number, and never takes the name of a file with other content", () => {
    const second = jpeg(800, 600);
    const two = (files: Record<string, Buffer>) =>
      read(
        {
          Places: table(PLACE_HEADINGS, place()),
          Photos: table(
            PHOTO_HEADINGS,
            photo({ "File name": "praia.jpg" }),
            photo({
              "File name": "outra.jpg",
              "What it shows": "Outra foto",
            }),
          ),
        },
        TODAY,
        files,
      );
    // From an earlier run: a file with other content under the first name.
    const earlier = { "praia-de-exemplo-1.jpg": jpeg(1, 1) };
    const mine = { "praia.jpg": beach, "outra.jpg": second, ...earlier };
    const first = two(mine);
    expect(first.file.places[0]?.photos?.map((row) => row.file)).toEqual([
      "praia-de-exemplo-2.jpg",
      "praia-de-exemplo-3.jpg",
    ]);
    expect(first.copies).toEqual([
      { file: "praia-de-exemplo-2.jpg", bytes: beach },
      { file: "praia-de-exemplo-3.jpg", bytes: second },
    ]);
    // With the copies in the folder and nothing else changed, the file is the
    // same and there is nothing to copy.
    const after = {
      "praia-de-exemplo-2.jpg": beach,
      "praia-de-exemplo-3.jpg": second,
    };
    const again = two({ ...mine, ...after });
    expect(again.file).toEqual(first.file);
    expect(again.copies).toEqual([]);
    // A new picture under the owner's same name takes the next free number.
    const newer = two({ ...mine, ...after, "praia.jpg": jpeg(1024, 768) });
    expect(newer.file.places[0]?.photos?.map((row) => row.file)).toEqual([
      "praia-de-exemplo-4.jpg",
      "praia-de-exemplo-3.jpg",
    ]);
    expect(newer.copies).toEqual([
      { file: "praia-de-exemplo-4.jpg", bytes: jpeg(1024, 768) },
    ]);
  });

  it("takes a photo the owner already named as the clean name is, with nothing to copy", () => {
    const { file, copies } = read(
      sheet({ "File name": "praia-de-exemplo-1.jpg" }),
      TODAY,
      { "praia-de-exemplo-1.jpg": beach },
    );
    expect(file.places[0]?.photos).toEqual([loaded]);
    expect(copies).toEqual([]);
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
        {
          Places: numbered(
            PLACE_HEADINGS,
            "Checked on",
            place({ "Checked on": text }),
          ),
        },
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

describe("what the review of the extras found", () => {
  const at = "Photos row 4, Praia de exemplo: ";
  const boatAt = "Boats row 4, Belém (exemplo): ";
  const photo = (cells: Record<string, string> = {}) => ({
    Place: "Praia de exemplo",
    Status: "Ready",
    "File name": "praia.jpg",
    "What it shows": "A praia",
    "Author's credit": "Fotógrafa de exemplo",
    "Permission on": "2026-12-19",
    "No recognizable person": "1",
    ...cells,
  });
  const beach = jpeg(640, 480);
  const sheet = (...rows: Record<string, string>[]) => ({
    Places: table(PLACE_HEADINGS, place()),
    Photos: table(MORE_PHOTOS, ...rows),
  });
  const load = (...rows: Record<string, string>[]) =>
    read(sheet(...rows), TODAY, { "praia.jpg": beach });

  it.each([
    ["CC BY?", `its "License" isn't checked yet, so the photo stays out`],
    ["a confirmar", `its "License" isn't checked yet, so the photo stays out`],
    ["?", `its "License" isn't checked yet, so the photo stays out`],
    // No real line has this number: none starts with 0 after its area code.
    [
      "CC BY, ligue 91 00000-0001",
      '"License" holds a number, so the photo stays out',
    ],
  ])('leaves out a photo whose License is "%s"', (license, why) => {
    const { file, left } = load(photo({ License: license }));
    expect(file.places[0]).not.toHaveProperty("photos");
    expect(left).toEqual([`${at}${why}`]);
  });

  it.each(["CC BY 4.0", "CC BY-SA 4.0"])(
    'publishes the License "%s"',
    (said) => {
      const { file, left } = load(photo({ License: said }));
      expect(file.places[0]?.photos).toMatchObject([{ license: said }]);
      expect(left).toEqual([]);
    },
  );

  it.each([
    ["Author's credit", "Quem tirou?"],
    ["What it shows", "A praia do trapiche?"],
  ])('leaves out a photo with a "?" in "%s"', (heading, text) => {
    const { file, left } = load(photo({ [heading]: text }));
    expect(file.places[0]).not.toHaveProperty("photos");
    expect(left).toEqual([
      `${at}its "${heading}" isn't checked yet, so the photo stays out`,
    ]);
  });

  it.each([
    ["the same file name", "praia.jpg"],
    ["another name with the same bytes", "copia.jpg"],
  ])("leaves out the same photo given twice: %s", (_, second) => {
    const rows = [
      photo(),
      photo({ "File name": second, "What it shows": "De novo" }),
    ];
    const files = { "praia.jpg": beach, "copia.jpg": jpeg(640, 480) };
    const first = read(sheet(...rows), TODAY, files);
    expect(first.file.places[0]?.photos).toMatchObject([
      { file: "praia-de-exemplo-1.jpg", alt: { "pt-BR": "A praia" } },
    ]);
    expect(first.left).toEqual([
      "Photos row 5, Praia de exemplo: it is the same photo as row 4's, so it stays out",
    ]);
    const again = read(sheet(...rows), TODAY, {
      ...files,
      "praia-de-exemplo-1.jpg": beach,
    });
    expect(again.file).toEqual(first.file);
    expect(again.left).toEqual(first.left);
    expect(again.copies).toEqual([]);
  });

  it.each([
    "https://wa.me/5591000000001",
    "https://api.whatsapp.com/send?phone=5591000000001",
  ])('leaves out the "Page link" %s with a note', (link) => {
    const { file, notes } = load(photo({ "Page link": link }));
    expect(file.places[0]?.photos).toHaveLength(1);
    expect(file.places[0]?.photos).not.toMatchObject([{ sourceUrl: link }]);
    expect(notes).toEqual([
      `${at}its "Page link" opens WhatsApp or Telegram, so the photo has no link in the file`,
    ]);
  });

  const boats = (cells: Record<string, string>) =>
    read({ Boats: table(EXTRAS, boat(cells)) });
  const UNUSED = `${boatAt}"Holidays" and "All holidays listed" aren't used, because the file has no price for this boat`;

  it.each<[string, Record<string, string>]>([
    ["holidays", { Holidays: "25 Dec" }],
    ["the tick", { "All holidays listed": "1" }],
    [
      "holidays and a price that can't be read",
      {
        Holidays: "25 Dec",
        "Weekday price": "grátis",
      },
    ],
    [
      "holidays and prices checked after they run out",
      {
        Holidays: "25 Dec",
        "Weekday price": "14",
        "Valid from": "2026-01-01",
        "Valid until": "2026-12-01",
      },
    ],
  ])("says so when %s can't be used without a price", (_, cells) => {
    expect(boats(cells).notes).toContain(UNUSED);
  });

  it("says nothing about holidays a boat doesn't have", () => {
    expect(boats({ "All holidays listed": "0" }).notes).toEqual([]);
  });

  it("notes how every price it takes was read, in one line with two decimals", () => {
    const { notes } = boats({
      "Weekday price": "14",
      "Saturday price": "14.5",
      "Sunday price": "R$ 500,00",
      Holidays: "25 Dec",
      "All holidays listed": "1",
    });
    expect(notes).toEqual([
      `${boatAt}"Weekday price" is read as R$ 14,00; "Saturday price" is read as R$ 14,50; "Sunday price" is read as R$ 500,00`,
    ]);
  });

  it.each([
    // What a date cell holds.
    ["46156", "R$ 46.156,00"],
    ["1400", "R$ 1.400,00"],
    ["500,01", "R$ 500,01"],
    // Six digits or more may be someone's number, so it isn't repeated.
    ["1234567", "a number"],
  ])('leaves out a price of "%s", more than a fare can be', (written, said) => {
    const { file, notes } = boats({ "Weekday price": written });
    expect(file.boats[0]).not.toHaveProperty("fares");
    expect(notes).toEqual([
      `${boatAt}"Weekday price" is left out: ${said} is more than R$ 500,00, the most a fare can be`,
    ]);
  });

  it("leaves out a place whose slug is longer than the site takes", () => {
    const fits = "a".repeat(100);
    const long = "b".repeat(101);
    const { file, left } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ Name: fits }),
        place({ Name: long }),
      ),
    });
    expect(file.places.map((row) => row.slug)).toEqual([fits]);
    expect(left).toEqual([
      `Places row 5, ${long}: its name is too long for the site. Use a shorter one`,
    ]);
  });

  const unknown = (tab: string, heading: string) =>
    `${tab}: the column headed "${heading}" isn't one this command reads, so nothing in it is used. Check the heading`;

  it("names each heading it doesn't know that a Ready row fills, on every tab", () => {
    const { notes } = read(
      {
        Places: table([...PLACE_HEADINGS, "Tip"], place({ Tip: "Leve água." })),
        Boats: table(
          [...BOAT_HEADINGS, "Weekday prices", "Boat type"],
          boat({ "Weekday prices": "14", "Boat type": "rápido" }),
          boat({ "Weekday prices": "15", To: "Outro (exemplo)" }),
        ),
        "Moto-taxi": table([...SERVICE_HEADINGS, "Apelido"], {
          Status: "Ready",
          Apelido: "Exemplo",
        }),
        Photos: table([...PHOTO_HEADINGS, "Ligue 91 00000-0001"], {
          Status: "Ready",
          "Ligue 91 00000-0001": "x",
        }),
      },
      TODAY,
    );
    expect(notes.filter((line) => line.includes("column headed"))).toEqual([
      unknown("Places", "Tip"),
      unknown("Boats", "Weekday prices"),
      unknown("Boats", "Boat type"),
      unknown("Moto-taxi", "Apelido"),
      unknown("Photos", "a number"),
    ]);
  });

  it("says nothing of a known heading, or of one no Ready row fills", () => {
    const { notes } = read({
      Places: table(
        [...PLACE_HEADINGS, "Extra"],
        place({ Notes: "Uma nota." }),
        place({ Name: "Outra", Status: "Draft", Extra: "x" }),
      ),
      Boats: table([...BOAT_HEADINGS, "Notes"], boat({ Notes: "x" })),
      "Moto-taxi": table([...SERVICE_HEADINGS, "Notes"], {
        Status: "Ready",
        Notes: "x",
      }),
      Photos: table([...PHOTO_HEADINGS, "Notes"], {
        Status: "Ready",
        Notes: "x",
      }),
    });
    expect(notes).toEqual([]);
  });
});

describe("what the third review of the extras found", () => {
  const boatAt = "Boats row 4, Belém (exemplo): ";
  const placeAt = "Places row 4, Praia de exemplo: ";
  const at = "Photos row 4, Praia de exemplo: ";
  const photo = (cells: Record<string, string> = {}) => ({
    Place: "Praia de exemplo",
    Status: "Ready",
    "File name": "praia.jpg",
    "What it shows": "A praia",
    "Author's credit": "Fotógrafa de exemplo",
    "Permission on": "2026-12-19",
    "No recognizable person": "1",
    ...cells,
  });
  const load = (
    cells: Record<string, string> = {},
    photos:
      Record<string, Buffer> | ((name: string) => Buffer | null | undefined) = {
      "praia.jpg": jpeg(640, 480),
    },
  ) =>
    contentFromSheet(
      workbook({
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(MORE_PHOTOS, photo(cells)),
      }),
      TODAY,
      typeof photos === "function" ? photos : (name) => photos[name],
    );

  it.each([
    ["1", 1, "1 minute"],
    ["45", 45, "45 minutes"],
    ["300", 300, "300 minutes"],
  ])(
    'says how it read "%s" in "Crossing minutes"',
    (written, minutes, words) => {
      const { file, notes } = read({
        Boats: table(EXTRAS, boat({ "Crossing minutes": written })),
      });
      expect(file.boats[0]?.crossingMinutes).toBe(minutes);
      expect(notes).toEqual([
        `${boatAt}"Crossing minutes" is read as ${words}`,
      ]);
    },
  );

  // No real line has the first number.
  it.each(["91900000000", "46156", "1400", "301"])(
    'leaves out a crossing of "%s" minutes, without repeating it',
    (written) => {
      const { file, notes } = read({
        Boats: table(EXTRAS, boat({ "Crossing minutes": written })),
      });
      expect(file.boats[0]).not.toHaveProperty("crossingMinutes");
      expect(notes).toEqual([
        `${boatAt}"Crossing minutes" is left out: it is more than 300 minutes, the longest crossing this command takes. Write it in minutes, like 45`,
      ]);
    },
  );

  it.each([
    ["Places", "Tips", [...PLACE_HEADINGS, "Tips"]],
    ["Boats", "Weekday price", EXTRAS],
    ["Photos", "License", MORE_PHOTOS],
  ])(
    'stops at a %s tab with two columns headed "%s"',
    (name, heading, headings) => {
      // As headings are compared: the case and the spaces around don't count.
      const again = ` ${heading.toUpperCase()} `;
      expect(() => read({ [name]: table([...headings, again]) })).toThrowError(
        `the ${name} tab has two columns headed "${heading}"`,
      );
    },
  );

  it("doesn't stop at a heading it doesn't read that is there twice", () => {
    expect(() =>
      read({
        Places: table([...PLACE_HEADINGS, "Notes", "Extra", "Extra"]),
      }),
    ).not.toThrow();
  });

  const CHATS = [
    "https://www.wa.me/5591000000001",
    "https://wa.me?phone=5591000000001",
    "https://t.me/+5591000000001",
    "HTTPS://Chat.WhatsApp.com:443/5591000000001",
  ];

  it.each(CHATS)("says that the link %s shows a number", (link) => {
    const { notes } = read({
      Places: table(PLACE_HEADINGS, place({ "Page or map link": link })),
      Boats: table(BOAT_HEADINGS, boat({ "Page or map link": link })),
    });
    const will =
      '"Page or map link" holds a number that visitors will see, so check that its owner agreed';
    expect(notes).toEqual([`${placeAt}${will}`, `${boatAt}${will}`]);
  });

  it("claims no number for a chat link that shows none", () => {
    const { notes } = read({
      Places: table(
        PLACE_HEADINGS,
        place({ "Page or map link": "https://t.me/canal_de_exemplo" }),
      ),
    });
    expect(notes).toEqual([
      `${placeAt}"Page or map link" opens WhatsApp or Telegram, which may show someone's number, so check that its owner agreed`,
    ]);
  });

  it.each(CHATS)("gives a photo no link to %s", (link) => {
    const { content, notes } = load({ "Page link": link });
    expect((content as File).places[0]?.photos?.[0]).not.toHaveProperty(
      "sourceUrl",
    );
    expect(notes).toEqual([
      `${at}its "Page link" opens WhatsApp or Telegram, so the photo has no link in the file`,
    ]);
  });

  it.each([
    "https://notwa.me/foto",
    "https://example.org/wa.me/foto",
    "https://wa.me.example.org/foto",
  ])("takes %s as any other link", (link) => {
    const { content, notes } = load({ "Page link": link });
    expect((content as File).places[0]?.photos?.[0]).toMatchObject({
      sourceUrl: link,
    });
    expect(notes).toEqual([]);
  });

  // The names a phone gives its files hold numbers.
  const HIDDEN = 'the file its "File name" names';
  const NAME = "IMG_20261220_101010";
  it.each([
    [
      "is not there",
      `${NAME}.jpg`,
      undefined,
      `${HIDDEN} isn't in the folder photos beside the content file`,
    ],
    ["has a path", `a/${NAME}.jpg`, undefined, `${HIDDEN} isn't`],
    ["is no image", `${NAME}.heic`, undefined, `${HIDDEN} isn't a JPEG`],
    ["is a link", `${NAME}.jpg`, null, `${HIDDEN} in the folder photos`],
    ["is not a photo", `${NAME}.jpg`, Buffer.from("texto"), HIDDEN],
    ["has no size", `${NAME}.jpg`, bytes([0xff, 0xd8, 0xff]), HIDDEN],
  ])("names no number of a file that %s", (_, fileName, found, words) => {
    const { left } = load({ "File name": fileName }, () => found);
    expect(left).toHaveLength(1);
    expect(left[0]).toContain(words);
    expect(left[0]).not.toMatch(/20261220|101010|a number/);
  });

  const NOTHING = [
    "-",
    "n/a",
    " N/A ",
    "TODO",
    "tbd",
    "não sei",
    "Nao  Sei",
    "Desconhecido",
    "UNKNOWN",
    "?",
  ];
  it.each(
    ["License", "Author's credit"].flatMap((heading) =>
      NOTHING.map((said) => [heading, said] as const),
    ),
  )('takes a "%s" of "%s" as not checked', (heading, said) => {
    const { content, left } = load({ [heading]: said });
    expect((content as File).places[0]).not.toHaveProperty("photos");
    expect(left).toEqual([
      `${at}its "${heading}" isn't checked yet, so the photo stays out`,
    ]);
  });

  it.each(["Domínio público", "Unknown Pleasures Fotografia", "CC BY-SA 4.0"])(
    'publishes the License "%s"',
    (license) => {
      const { content } = load({ License: license });
      expect((content as File).places[0]?.photos?.[0]).toMatchObject({
        license,
      });
    },
  );
});

describe("what the fourth review of the extras found", () => {
  const placeAt = "Places row 4, Praia de exemplo: ";
  const boatAt = "Boats row 4, Belém (exemplo): ";
  const at = "Photos row 4, Praia de exemplo: ";
  const photo = (cells: Record<string, string> = {}) => ({
    Place: "Praia de exemplo",
    Status: "Ready",
    "File name": "praia.jpg",
    "What it shows": "A praia",
    "Author's credit": "Fotógrafa de exemplo",
    "Permission on": "2026-12-19",
    "No recognizable person": "1",
    ...cells,
  });
  const beach = jpeg(640, 480);
  /** The place and its Ready photo, read with `found` in place of the photos folder. It holds the photo, and nothing else, unless a test says otherwise. */
  const load = (
    cells: Record<string, string> = {},
    found: PhotoReader = (name) => (name === "praia.jpg" ? beach : undefined),
  ) =>
    contentFromSheet(
      workbook({
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(MORE_PHOTOS, photo(cells)),
      }),
      TODAY,
      found,
    );
  const OPENED =
    "can't be opened, so the photo stays out. Check that this computer can read the file";
  /** What the file says of the place's first photo; undefined when the photo stays out. */
  const firstPhoto = (content: unknown): Record<string, unknown> | undefined =>
    (
      (content as File).places[0]?.photos as
        Record<string, unknown>[] | undefined
    )?.[0];

  it("leaves out a photo whose file is there but can't be opened, with the reason", () => {
    const { content, left, copies } = load({}, () => UNREADABLE);
    expect((content as File).places[0]).not.toHaveProperty("photos");
    expect(copies).toEqual([]);
    expect(left).toEqual([`${at}its file "praia.jpg" ${OPENED}`]);
  });

  it("names no number of a file that can't be opened", () => {
    // The name a phone gives its files holds a number.
    const { left } = load(
      { "File name": "IMG_20261220_101010.jpg" },
      () => UNREADABLE,
    );
    expect(left).toEqual([`${at}the file its "File name" names ${OPENED}`]);
    expect(left.join()).not.toMatch(/20261220|101010|a number/);
  });

  it("gives a photo the next number when a file that can't be opened holds the clean name", () => {
    // What is under that name may be anything, so the name is taken.
    const { content, copies } = load({}, (name) =>
      name === "praia.jpg"
        ? beach
        : name === "praia-de-exemplo-1.jpg"
          ? UNREADABLE
          : undefined,
    );
    expect(firstPhoto(content)).toMatchObject({
      file: "praia-de-exemplo-2.jpg",
    });
    expect(copies).toEqual([{ file: "praia-de-exemplo-2.jpg", bytes: beach }]);
  });

  // What else a "License" or an "Author's credit" says when it says nothing.
  const SAYS_NOTHING = [
    "–",
    "—",
    "N/D",
    "ND",
    "Nenhum",
    "nenhuma",
    "sem licença",
    "Não informado",
  ];
  it.each(
    ["License", "Author's credit"].flatMap((heading) =>
      SAYS_NOTHING.map((said) => [heading, said] as const),
    ),
  )(
    'takes a "%s" of "%s" as nothing said, so as not checked',
    (heading, said) => {
      const { content, left } = load({ [heading]: said });
      expect((content as File).places[0]).not.toHaveProperty("photos");
      expect(left).toEqual([
        `${at}its "${heading}" isn't checked yet, so the photo stays out`,
      ]);
    },
  );

  it.each([
    ["License", "CC BY-ND 4.0"],
    ["License", "Sem licença comercial, CC BY-NC 4.0"],
    ["Author's credit", "Estúdio Não Informado"],
  ])(
    'publishes a "%s" of "%s": a word that says nothing is only part of the cell',
    (heading, said) => {
      const { content } = load({ [heading]: said });
      expect(firstPhoto(content)).toMatchObject({
        [heading === "License" ? "license" : "credit"]: said,
      });
    },
  );

  it.each([
    [
      "https://telegram.me/+5591000000001",
      '"Page or map link" holds a number that visitors will see, so check that its owner agreed',
    ],
    [
      "https://www.telegram.me/usuario_de_exemplo",
      '"Page or map link" opens WhatsApp or Telegram, which may show someone\'s number, so check that its owner agreed',
    ],
  ])("takes the link %s as one to a chat", (link, said) => {
    const { notes } = read({
      Places: table(PLACE_HEADINGS, place({ "Page or map link": link })),
      Boats: table(BOAT_HEADINGS, boat({ "Page or map link": link })),
    });
    expect(notes).toEqual([`${placeAt}${said}`, `${boatAt}${said}`]);
    // A photo's link to a chat never reaches the file.
    expect(load({ "Page link": link }).notes).toEqual([
      `${at}its "Page link" opens WhatsApp or Telegram, so the photo has no link in the file`,
    ]);
  });

  it.each([
    "https://a:b@example.org/foto",
    "https://alguem@example.org/foto",
    "http://a:b@example.org/foto",
  ])(
    'leaves out the "Page link" %s, which holds a user name or a password, without repeating it',
    (link) => {
      const { content, notes } = load({ "Page link": link });
      // The photo stays; only its link is left out.
      expect(firstPhoto(content)).toMatchObject({
        file: "praia-de-exemplo-1.jpg",
      });
      expect(firstPhoto(content)).not.toHaveProperty("sourceUrl");
      expect(notes).toEqual([
        `${at}its "Page link" holds a user name or a password, so the photo has no link in the file. Write the link without them`,
      ]);
      expect(notes.join()).not.toMatch(/a:b|alguem/);
    },
  );

  it.each([
    "https://commons.wikimedia.org/w/index.php?curid=12345678",
    // The "@" is in the path, not a user name.
    "https://www.flickr.com/photos/12345678@N02/50123456789/",
  ])(
    'keeps the "Page link" %s, and says that visitors will see its number',
    (link) => {
      const { content, notes } = load({ "Page link": link });
      expect(firstPhoto(content)).toMatchObject({ sourceUrl: link });
      expect(notes).toEqual([
        `${at}its "Page link" holds a number that visitors will see, so check that its owner agreed`,
      ]);
    },
  );

  it.each([
    // Fewer than six digits in all.
    "https://commons.wikimedia.org/wiki/File:Praia_de_exemplo_-_2026.jpg",
    "https://www.flickr.com/photos/alguem_de_exemplo/",
    "https://example.org/foto",
  ])('says nothing of the "Page link" %s', (link) => {
    const { content, notes } = load({ "Page link": link });
    expect(firstPhoto(content)).toMatchObject({ sourceUrl: link });
    expect(notes).toEqual([]);
  });

  const untitled = (tab: string, letter: string) =>
    `${tab}: the column ${letter} has no heading in row 1, so nothing in it is used. Write its heading there`;
  const aboutAColumn = (notes: string[]) =>
    notes.filter((line) => line.includes("column"));

  it("names, by its letter, a column with no heading in row 1 that a Ready row fills", () => {
    const { notes } = read({
      Places: table(
        PLACE_HEADINGS,
        // A cell with nothing but spaces is empty.
        place({ L: " ", M: "Leve água." }),
        place({ Name: "Outra praia", Status: "Draft", Z: "x" }),
      ),
      // From left to right: Z comes before AA.
      Boats: table(BOAT_HEADINGS, boat({ AA: "14", Z: "x" })),
    });
    expect(aboutAColumn(notes)).toEqual([
      untitled("Places", "M"),
      untitled("Boats", "Z"),
      untitled("Boats", "AA"),
    ]);
  });

  it("says nothing of a column of today's tabs, Status and the rest, when each has its heading", () => {
    const { notes } = read({
      Places: table([...PLACE_HEADINGS, "Tips"], place({ Tips: "Leve água." })),
      Boats: table(
        EXTRAS,
        boat({
          "Weekday price": "14",
          "Boat kind": "rápido",
          "Crossing minutes": "45",
        }),
      ),
      "Moto-taxi": table(SERVICE_HEADINGS, driver()),
      Photos: table(
        MORE_PHOTOS,
        photo({
          License: "CC BY 4.0",
          "Page link": "https://example.org/foto",
        }),
      ),
    });
    expect(aboutAColumn(notes)).toEqual([]);
  });
});

/** The tab with the reader's word on what some of its cells were, by cell. */
const typed = (sheet: Sheet, kinds: Record<string, Kind>): Sheet =>
  Object.assign(sheet, { kinds: new Map(Object.entries(kinds)) });

/** The cell of row 4 under a heading. */
const at4 = (headings: string[], heading: string) =>
  `${letter(headings.indexOf(heading) + 1)}4`;

/** A tab whose cell under `heading` in row 4 is a number cell when it holds only a number. */
const numbered = (
  headings: string[],
  heading: string,
  row: Record<string, string>,
) =>
  typed(table(headings, row), {
    [at4(headings, heading)]: /^[\d.]+$/.test(row[heading] ?? "")
      ? "number"
      : "text",
  });

describe("what kind of cell was filled in", () => {
  const where = "Boats row 4, Belém (exemplo): ";
  const one = (heading: string, value: string, kind: Kind) =>
    read({
      Boats: typed(table(EXTRAS, boat({ [heading]: value })), {
        [at4(EXTRAS, heading)]: kind,
      }),
    });

  it.each(["Weekday price", "Holiday price"])(
    'takes no fare from a ticked box in "%s"',
    (heading) => {
      const { file, notes } = one(heading, "1", "boolean");
      expect(file.boats[0]).not.toHaveProperty("fares");
      expect(notes).toEqual([
        `${where}"${heading}" is left out: it is a tick box, not an amount. Write it like "R$ 14,00", "14,00" or 14.5`,
      ]);
    },
  );

  it("takes no crossing time from a ticked box", () => {
    const { file, notes } = one("Crossing minutes", "1", "boolean");
    expect(file.boats[0]).not.toHaveProperty("crossingMinutes");
    expect(notes).toEqual([
      `${where}"Crossing minutes" is left out: it is a tick box, not a number of minutes. Write it like 45`,
    ]);
  });

  it('still takes a ticked box in "All holidays listed"', () => {
    const { file } = read({
      Boats: typed(
        table(
          EXTRAS,
          boat({
            "Weekday price": "14",
            Holidays: "25 Dec",
            "All holidays listed": "1",
          }),
        ),
        { [at4(EXTRAS, "All holidays listed")]: "boolean" },
      ),
    });
    expect(file.boats[0]?.fares).toHaveProperty("holidayCoverage");
  });

  it.each(["0.30", ".5", "0.5"])(
    'reads no time from the typed text "%s"',
    (value) => {
      const { file, left } = one("Departure times", value, "text");
      expect(file.boats).toEqual([]);
      expect(left).toEqual([
        `${where}"Departure times" isn't a list of times such as 7:00, 11:30`,
      ]);
    },
  );

  it("reads no time from a number cell that holds no whole minute", () => {
    expect(one("Departure times", "0.1234", "number").file.boats).toEqual([]);
  });

  it("says which time it read from a number cell", () => {
    const { file, notes } = one(
      "Departure times",
      "0.2916666666666667",
      "number",
    );
    expect(file.boats[0]?.departures).toEqual(["07:00"]);
    expect(notes).toEqual([`${where}"Departure times" is read as 07:00`]);
  });

  it("reads no time from a part of a day typed in an exception", () => {
    const { file, left } = one("Exceptions", "25 Dec: 0.30", "text");
    expect(file.boats).toEqual([]);
    expect(left).toHaveLength(1);
  });
});

describe("what is private in a free text", () => {
  const where = "Places row 4, Praia de exemplo: ";
  const photoAt = "Photos row 4, Praia de exemplo: ";
  const TIPS = [...PLACE_HEADINGS, "Tips"];
  const CHAT = "a link to WhatsApp or Telegram";
  const LOGIN = "a link with a user name or a password";
  const PRIVATE: [string, string][] = [
    ["Reserve em https://wa.me/message/ABCDEF", CHAT],
    ["Fale em https://t.me/fulana", CHAT],
    ["Fale (wa.me/message/ABCDEF).", CHAT],
    ["Grupo: CHAT.WHATSAPP.COM/ABCDEF, entre lá", CHAT],
    ["Canal HTTPS://TELEGRAM.ME/FULANA!", CHAT],
    ["Escreva para t.me.", CHAT],
    ["Veja https://a:b@example.org/x", LOGIN],
    ["Veja (HTTPS://ana@example.org), depois volte.", LOGIN],
  ];
  const fix = (what: string) =>
    what === CHAT ? "Write it without the link" : "Write the link without them";
  const load = (headings: string[], cells: Record<string, string>) =>
    read({ Places: table(headings, place(cells)) });

  it.each(PRIVATE)('leaves out "Tips" that say "%s"', (text, what) => {
    const { file, notes } = load(TIPS, { Tips: text });
    expect(file.places[0]).not.toHaveProperty("tips");
    expect(notes).toEqual([
      `${where}"Tips" is left out: it holds ${what}. ${fix(what)}`,
    ]);
  });

  it.each(PRIVATE)('leaves out "How to get there" as "%s"', (text, what) => {
    const { file, notes } = load(TIPS, { "How to get there": text });
    expect(file.places[0]).not.toHaveProperty("howToGetThere");
    expect(notes).toEqual([
      `${where}"How to get there" is left out: it holds ${what}. ${fix(what)}`,
    ]);
  });

  it.each([
    "Veja https://example.org/x?a=1 e about.me/fulana",
    "Mapa: https://example.org/@ana, no chat.me.example",
  ])('keeps an ordinary link: "%s"', (text) => {
    const { file, notes } = load(TIPS, { Tips: text });
    expect(file.places[0]?.tips).toEqual({ "pt-BR": text });
    expect(notes).toEqual([]);
  });

  it.each(["What it shows", "Author's credit", "License"])(
    'keeps a photo out for a chat link or a login in "%s"',
    (heading) => {
      for (const [text, what] of PRIVATE) {
        const { file, left } = read(
          {
            Places: table(PLACE_HEADINGS, place()),
            Photos: table(MORE_PHOTOS, {
              Place: "Praia de exemplo",
              Status: "Ready",
              "File name": "praia.jpg",
              "What it shows": "A praia",
              "Author's credit": "Fotógrafa de exemplo",
              "Permission on": "2026-12-19",
              "No recognizable person": "1",
              [heading]: text,
            }),
          },
          TODAY,
          { "praia.jpg": jpeg(640, 480) },
        );
        expect(file.places[0]).not.toHaveProperty("photos");
        expect(left).toEqual([
          `${photoAt}"${heading}" holds ${what}, so the photo stays out. ${fix(what)}`,
        ]);
      }
    },
  );

  it.each([
    "Ligar antes: 91 00000-0001",
    "Chame +55 (91) 00000-0001.",
    "Ligue 0000 0001",
    "Ligue 91.00000.0001",
  ])('leaves out "Tips" with a phone number: "%s"', (text) => {
    const { file, notes } = load(TIPS, { Tips: text });
    expect(file.places[0]).not.toHaveProperty("tips");
    expect(notes).toEqual([
      `${where}"Tips" is left out: it holds what looks like a phone number. Write it without the number`,
    ]);
  });

  it.each([
    "Abre das 08:00 às 18:00, de 2026-12-01 a 31/03/2027.",
    "Entrada R$ 10,00 a R$ 25,00 em 01-12-2026",
  ])('keeps "Tips" with no phone number: "%s"', (text) => {
    expect(load(TIPS, { Tips: text }).file.places[0]?.tips).toEqual({
      "pt-BR": text,
    });
  });
});

describe("a photo cut short", () => {
  const load = (name: string, image: Buffer) =>
    read(
      {
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(PHOTO_HEADINGS, {
          Place: "Praia de exemplo",
          Status: "Ready",
          "File name": name,
          "What it shows": "A praia",
          "Author's credit": "Fotógrafa de exemplo",
          "Permission on": "2026-12-19",
          "No recognizable person": "1",
        }),
      },
      TODAY,
      { [name]: image },
    );

  it.each([
    [
      "a PNG that ends after its header",
      "a.png",
      () => png(1, 1).subarray(0, 33),
    ],
    ["a PNG with no end part", "a.png", () => png(1, 1).subarray(0, -12)],
    [
      "a PNG cut inside its last part",
      "a.png",
      () => png(1, 1).subarray(0, -1),
    ],
    ["a JPEG with no scan", "a.jpg", () => jpeg(1, 1).subarray(0, -13)],
    [
      "a JPEG with no end after its scan",
      "a.jpg",
      () => jpeg(1, 1).subarray(0, -2),
    ],
    [
      "a WebP shorter than it says",
      "a.webp",
      () => webpExtended(1, 1).subarray(0, -1),
    ],
  ])("keeps out %s", (_what, name, image) => {
    const { file, left, copies } = load(name, image());
    expect(file.places[0]).not.toHaveProperty("photos");
    expect(copies).toEqual([]);
    expect(left).toEqual([
      `Photos row 4, Praia de exemplo: its file "${name}" isn't a whole image, so the photo stays out. Copy it again from the original, or save it again`,
    ]);
  });

  it.each([
    ["a.png", () => png(1, 1)],
    ["a.jpg", () => Buffer.concat([jpeg(1, 1), Buffer.alloc(8)])],
    ["a.webp", () => webpLossy(1, 1)],
  ])("takes the whole image %s", (name, image) => {
    expect(load(name, image()).file.places[0]).toHaveProperty("photos");
  });
});

describe("a Photos tab without a column a photo needs", () => {
  const row = (cells: Record<string, string> = {}) => ({
    Place: "Praia de exemplo",
    Status: "Ready",
    "File name": "a.jpg",
    "What it shows": "A praia",
    "Author's credit": "Fotógrafa de exemplo",
    "Permission on": "2026-12-19",
    "No recognizable person": "1",
    ...cells,
  });
  const without = (heading: string) =>
    PHOTO_HEADINGS.filter((other) => other !== heading);
  const load = (headings: string[]) => {
    const rows = [row(), row()].map((cells) =>
      Object.fromEntries(
        Object.entries(cells).filter(([heading]) => headings.includes(heading)),
      ),
    );
    return read(
      {
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(headings, ...rows),
      },
      TODAY,
      { "a.jpg": jpeg(1, 1) },
    );
  };

  it.each(["File name", "What it shows", "Author's credit"])(
    'says once that there is no column "%s", and lists each photo as left out',
    (heading) => {
      const { left, notes } = load(without(heading));
      expect(notes).toEqual([
        `Photos: the tab has no column headed "${heading}", so no photo is used. Add the column`,
      ]);
      expect(left).toEqual(
        [4, 5].map(
          (n) =>
            `Photos row ${n}, Praia de exemplo: the tab lacks a column a photo needs, so the photo stays out`,
        ),
      );
    },
  );

  it("says nothing of a missing column when no photo is Ready", () => {
    expect(
      read({ Photos: table(without("File name"), { Status: "Draft" }) }).notes,
    ).toEqual([]);
  });
});

describe("a heading that is there twice", () => {
  it.each([
    ["Places", "Name", PLACE_HEADINGS],
    ["Boats", "Status", BOAT_HEADINGS],
    ["Moto-taxi", "Phone", SERVICE_HEADINGS],
    ["Photos", "Place", PHOTO_HEADINGS],
  ])(
    'reads the last column of a %s tab headed twice "%s", and says so once',
    (name, heading, headings) => {
      const { notes } = read({
        [name]: table([...headings, heading, heading]),
      });
      expect(notes).toEqual([
        `${name}: more than one column is headed "${heading}", so only the last one is read. Keep one of them`,
      ]);
    },
  );

  it("takes what the last of the two columns says", () => {
    const sheet = table([...PLACE_HEADINGS, "Description"], place());
    const column = letter(PLACE_HEADINGS.length + 1);
    sheet.get(4)![column] = "A outra praia.";
    const { file } = read({ Places: sheet });
    expect(JSON.stringify(file.places[0])).toContain("A outra praia.");
  });
});

describe("a holiday written as a date", () => {
  const holiday = (written: string) =>
    read({
      Boats: table(
        HOLIDAYS,
        boat({ "Weekday price": "14", Holidays: written }),
      ),
    }).notes.join("\n");

  it.each(["25/12/2026", "25-12-2026", "5.1.27", "2026/12/25"])(
    'shows "%s" in the note',
    (written) => {
      expect(holiday(written)).toContain(
        `its holiday "${written}" can't be read`,
      );
    },
  );

  it.each(["91/00000/0001", "910000-0001", "99/99/9999"])(
    'still hides "%s"',
    (written) => {
      expect(holiday(written)).toContain(
        `its holiday "a number" can't be read`,
      );
    },
  );
});

describe("a payment that isn't there yet", () => {
  it.each(["Dinheiro; pix fora do ar", "Pix em breve"])(
    'takes no payment from "%s"',
    (written) => {
      const { file, notes } = read({
        Boats: table(EXTRAS, boat({ "How to pay": written })),
      });
      expect(file.boats[0]).not.toHaveProperty("payments");
      expect(notes.join()).toContain('"How to pay" says what there isn\'t');
    },
  );
});

describe("a place's or a boat's link that holds a login", () => {
  const LINK = { "Page or map link": "https://a:b@example.org/x" };
  const WHY =
    'its "Page or map link" holds a user name or a password. Write the link without them';

  it("keeps the place out", () => {
    const { file, left } = read({ Places: table(PLACE_HEADINGS, place(LINK)) });
    expect(file.places).toEqual([]);
    expect(left).toEqual([`Places row 4, Praia de exemplo: ${WHY}`]);
  });

  it("keeps the boat out", () => {
    const { file, left } = read({ Boats: table(BOAT_HEADINGS, boat(LINK)) });
    expect(file.boats).toEqual([]);
    expect(left).toEqual([`Boats row 4, Belém (exemplo): ${WHY}`]);
  });
});

describe("what the sixth review of the extras found", () => {
  const placeAt = "Places row 4, Praia de exemplo: ";
  const boatAt = "Boats row 4, Belém (exemplo): ";
  const photoAt = "Photos row 4, Praia de exemplo: ";
  const TIPS = [...PLACE_HEADINGS, "Tips"];
  const said = (cells: Record<string, string>) =>
    read({ Places: table(TIPS, place(cells)) });
  const photo = (cells: Record<string, string> = {}) => ({
    Place: "Praia de exemplo",
    Status: "Ready",
    "File name": "a.png",
    "What it shows": "A praia",
    "Author's credit": "Fotógrafa de exemplo",
    "Permission on": "2026-12-19",
    "No recognizable person": "1",
    ...cells,
  });
  const load = (
    cells: Record<string, string> = {},
    photos: Parameters<typeof read>[2] = { "a.png": png(1, 1) },
  ) =>
    read(
      {
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(MORE_PHOTOS, photo(cells)),
      },
      TODAY,
      photos,
    );

  it.each([
    "Ligue ９１ ９８８１２-３４５６",
    "Ligue 91 98-88-1234",
    "Ligue (91) 9 8812/3456",
    "Ligue 91 98812, 3456",
    "Ligue R$ 91 98812-3456",
  ])('leaves out "Tips" with a phone number written as "%s"', (text) => {
    const { file, notes } = said({ Tips: text });
    expect(file.places[0]).not.toHaveProperty("tips");
    expect(notes).toEqual([
      `${placeAt}"Tips" is left out: it holds what looks like a phone number. Write it without the number`,
    ]);
  });

  it.each([
    "Aberto das 08.00 - 18.00",
    "Das 08:00 às 18:00, R$ 14,00",
    "Das 8h30 às 17h30, R$ 1.200,50 por 12 pessoas",
    "Desde 05/03/2025, saídas 08:00, 10:00, 11:30",
  ])('keeps "Tips" with times, dates and prices: "%s"', (text) => {
    expect(said({ Tips: text }).file.places[0]).toHaveProperty("tips");
  });

  it('notes a number written in full-width digits in "How to get there"', () => {
    const { notes } = said({ "How to get there": "Ramal ９１００００" });
    expect(notes).toEqual([
      `${placeAt}"How to get there" holds a number that visitors will see, so check that its owner agreed`,
    ]);
  });

  const LOGINS = [
    "https:///a:b@example.org/x",
    "https:\\\\a:b@example.org",
    "https:/a:b@example.org",
  ];

  it.each(LOGINS)('leaves out "Tips" with the login in "%s"', (link) => {
    const { file, notes } = said({ Tips: `Veja ${link} antes.` });
    expect(file.places[0]).not.toHaveProperty("tips");
    expect(notes.join()).toContain("a link with a user name or a password");
  });

  it.each(LOGINS)('gives a photo no link for "%s"', (link) => {
    const { file, notes } = load({ "Page link": link });
    expect(JSON.stringify(file)).not.toContain("a:b@");
    expect(notes).toEqual([
      `${photoAt}its "Page link" holds a user name or a password, so the photo has no link in the file. Write the link without them`,
    ]);
  });

  it('keeps a link with an "@" in its path', () => {
    const link = "https://www.example.org/@fulana";
    expect(said({ Tips: link }).file.places[0]).toHaveProperty("tips");
    expect(JSON.stringify(load({ "Page link": link }).file)).toContain(link);
  });

  const CHATS = [
    "https://wa.link/abcdef",
    "tg://resolve?domain=fulana",
    "whatsapp://send?text=oi",
    "TG:resolve",
  ];

  it.each([...CHATS, "WA.LINK/abcdef"])(
    'leaves out "Tips" with the chat link "%s"',
    (link) => {
      const { file, notes } = said({ Tips: `Fale (${link}).` });
      expect(file.places[0]).not.toHaveProperty("tips");
      expect(notes.join()).toContain("a link to WhatsApp or Telegram");
    },
  );

  it.each(CHATS)('gives a photo no link for the chat link "%s"', (link) => {
    const { file, notes } = load({ "Page link": link });
    expect(JSON.stringify(file)).not.toContain('sourceUrl":"' + link);
    expect(notes).toEqual([
      `${photoAt}its "Page link" opens WhatsApp or Telegram, so the photo has no link in the file`,
    ]);
  });

  it('keeps "Tips" that only name WhatsApp', () => {
    const { file } = said({ Tips: "Pelo WhatsApp: pergunte no cais." });
    expect(file.places[0]).toHaveProperty("tips");
  });

  /** One part of a PNG: how much it holds, its four letters, that and a check. */
  const part = (type: string, held: string) =>
    Buffer.concat([
      size(held.length, 4, "be"),
      Buffer.from(type + held, "latin1"),
      Buffer.alloc(4),
    ]);
  /** A whole PNG with this part before its end. */
  const pngWith = (type: string, held: string) => {
    const whole = png(1, 1);
    return Buffer.concat([
      whole.subarray(0, -12),
      part(type, held),
      whole.subarray(-12),
    ]);
  };

  it.each([
    ["tEXt", "Comment\0Praia"],
    ["tEXt", "SoftwareX\0Praia"],
    ["zTXt", "Software\0\0x"],
    ["iTXt", "Description\0\0\0\0\0x"],
    ["tIME", "1234567"],
  ])("keeps out a PNG with a %s part holding %j", (type, held) => {
    const { file, left, copies } = load({}, { "a.png": pngWith(type, held) });
    expect(file.places[0]).not.toHaveProperty("photos");
    expect(copies).toEqual([]);
    expect(left).toEqual([
      `${photoAt}its file "a.png" still holds camera data, which can say where and when it was taken, so the photo stays out. Save a copy without it`,
    ]);
  });

  it("takes a PNG whose only text names its software", () => {
    const image = pngWith("tEXt", "Software\0Editor de exemplo");
    expect(load({}, { "a.png": image }).file.places[0]).toHaveProperty(
      "photos",
    );
  });

  const boatWith = (heading: string, value: string, kind: Kind) =>
    read({
      Boats: typed(table(EXTRAS, boat({ [heading]: value })), {
        [at4(EXTRAS, heading)]: kind,
      }),
    });

  it.each([
    ["0.5", "number"],
    ["R$ 0,99", "text"],
  ] as const)('takes no fare under R$ 1,00 from "%s"', (value, kind) => {
    const { file, notes } = boatWith("Weekday price", value, kind);
    expect(file.boats[0]).not.toHaveProperty("fares");
    expect(notes).toEqual([
      `${boatAt}"Weekday price" is left out: it is under R$ 1,00, which no fare is. A time or percentage cell holds such a number. Write it like "R$ 14,00", "14,00" or 14.5`,
    ]);
  });

  it("takes a fare of R$ 1,00", () => {
    const { file } = boatWith("Weekday price", "1", "number");
    expect(file.boats[0]).toHaveProperty("fares");
  });

  it('reads the number 0 in "Departure times" as midnight', () => {
    const { file, notes } = boatWith("Departure times", "0", "number");
    expect(file.boats[0]?.departures).toEqual(["00:00"]);
    expect(notes).toEqual([`${boatAt}"Departure times" is read as 00:00`]);
  });

  it('reads no time from the typed text "0"', () => {
    expect(boatWith("Departure times", "0", "text").file.boats).toEqual([]);
  });

  it.each(["N/A", "-", "TODO"])('uses no text from "%s"', (text) => {
    for (const heading of ["Tips", "How to get there"]) {
      const { file, notes } = said({ [heading]: text });
      expect(file.places[0]).not.toHaveProperty(
        heading === "Tips" ? "tips" : "howToGetThere",
      );
      expect(notes).toEqual([
        `${placeAt}"${heading}" is left out: it is not checked yet`,
      ]);
    }
    const { file, left } = load({ "What it shows": text });
    expect(file.places[0]).not.toHaveProperty("photos");
    expect(left).toEqual([
      `${photoAt}its "What it shows" isn't checked yet, so the photo stays out`,
    ]);
  });

  it.each(["cartao quebrado", "Pix, menos cartão"])(
    'takes no payment from "%s"',
    (written) => {
      const { file, notes } = read({
        Boats: table(EXTRAS, boat({ "How to pay": written })),
      });
      expect(file.boats[0]).not.toHaveProperty("payments");
      expect(notes.join()).toContain('"How to pay" says what there isn\'t');
    },
  );

  /** A folder where this photo opens, and nothing else does. */
  const closed = (also: Record<string, undefined> = {}) => {
    let reads = 0;
    return (name: string) => {
      // Ends the test where the command would never end.
      if (++reads > 1000) throw new Error("still looking for a name");
      if (name === "a.png") return png(1, 1);
      return name in also ? also[name] : (UNREADABLE as unknown as Buffer);
    };
  };

  it("stops when no name in the folder photos can be read", () => {
    expect(() => load({}, closed())).toThrow(
      "the folder photos can't be read: 100 names in a row couldn't be opened",
    );
  });

  it("still passes over one name that can't be read", () => {
    const { copies } = load(
      {},
      closed({ "praia-de-exemplo-2.png": undefined }),
    );
    expect(copies.map(({ file }) => file)).toEqual(["praia-de-exemplo-2.png"]);
  });
});

describe("what the seventh review of the extras found", () => {
  const photoAt = "Photos row 4, Praia de exemplo: ";
  const load = (link: string) =>
    read(
      {
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(MORE_PHOTOS, {
          Place: "Praia de exemplo",
          Status: "Ready",
          "File name": "a.png",
          "What it shows": "A praia",
          "Author's credit": "Fotógrafa de exemplo",
          "Permission on": "2026-12-19",
          "No recognizable person": "1",
          "Page link": link,
        }),
      },
      TODAY,
      { "a.png": png(1, 1) },
    );

  it.each([
    "https://example.org/photo?phone=%2B5591000000001",
    "https://example.org/photo?id=7&TEL=91000000001",
    "https://example.org/photo?contact_phone=91000000001",
    "https://example.org/photo?celular-2=91000000001",
    "https://example.org/photo#whatsapp=91000000001",
    "https://example.org/photo#/ver?zap=91000000001",
    "https://example.org/photo?telefone=91000000001",
    "https://example.org/photo?fone=91000000001",
  ])('gives a photo no link for "%s", which names a phone', (link) => {
    const { file, notes } = load(link);
    expect(file.places[0]).toHaveProperty("photos");
    expect(JSON.stringify(file)).not.toContain('sourceUrl":"' + link);
    expect(notes).toEqual([
      `${photoAt}its "Page link" has a part named for a phone number, so the photo has no link in the file. Write the link without it`,
    ]);
  });

  it.each([
    "https://example.org/photo?id=91000000001",
    "https://example.org/photo?hotel=91000000001#telhado=91000000001",
  ])('keeps the "Page link" %s, whose number is no named phone', (link) => {
    const { file, notes } = load(link);
    expect(JSON.stringify(file)).toContain(link);
    expect(notes).toEqual([
      `${photoAt}its "Page link" holds a number that visitors will see, so check that its owner agreed`,
    ]);
  });

  it.each(["https:a:b@example.org", "HTTP:a:b@example.org/x"])(
    'finds the login in "%s", which has no slash',
    (link) => {
      expect(JSON.stringify(load(link).file)).not.toContain("a:b@");
      const { file } = read({
        Places: table(
          [...PLACE_HEADINGS, "Tips"],
          place({ Tips: `Veja ${link} antes.` }),
        ),
      });
      expect(file.places[0]).not.toHaveProperty("tips");
    },
  );

  it.each([
    "mailto:fulana@example.org",
    "Escreva para fulana@example.org",
    "Por https: fulana@example.org",
  ])('takes no login from "%s"', (text) => {
    const { file } = read({
      Places: table([...PLACE_HEADINGS, "Tips"], place({ Tips: text })),
    });
    expect(file.places[0]).toHaveProperty("tips");
  });

  const tip = (text: string) =>
    read({
      Places: table([...PLACE_HEADINGS, "Tips"], place({ Tips: text })),
    }).file.places[0];

  it.each([
    "Ligue 91-98.12-3456",
    "Ligue (91) 98.12-34.56",
    "Ligue (91) 19.12-13.56-7",
    "Ligue 91-18.12-1356",
    "Ligue 91.18:12/1356",
  ])('takes no clock time out of the longer number in "%s"', (text) => {
    expect(tip(text)).not.toHaveProperty("tips");
  });

  it.each([
    "Aberto 08:00-18:00",
    "Aberto 08.00 - 18.00.",
    "Aberto das 8h30 às 17h",
    "Aberto 8h30-17h, 18h-22h30",
    "Aberto 08:00–12:00 e 14:00–18:00",
  ])('keeps "Tips" with whole times and ranges: "%s"', (text) => {
    expect(tip(text)).toHaveProperty("tips");
  });

  const priced = (cells: Record<string, string>) =>
    read({
      Boats: table(
        EXTRAS,
        boat({
          "Weekday price": "14",
          "All holidays listed": "1",
          ...cells,
        }),
      ),
    });

  it.each(["", "Natal", "-", ";"])(
    'gives no coverage when "Holidays" holds "%s"',
    (written) => {
      const { file } = priced({ Holidays: written });
      expect(file.boats[0]?.fares).not.toHaveProperty("holidayCoverage");
    },
  );

  it("reads no part of a day from a cell whose kind isn't told", () => {
    const { file } = read({
      Boats: table(BOAT_HEADINGS, boat({ "Departure times": "0.5" })),
    });
    expect(file.boats).toEqual([]);
  });
});

describe("what the eighth review of the extras found", () => {
  const where = "Boats row 4, Belém (exemplo): ";
  const priced = (cells: Record<string, string>) =>
    table(
      EXTRAS,
      boat({ "Weekday price": "14", "All holidays listed": "1", ...cells }),
    );

  it.each([
    "https://example.org/photo?phoneNumber=91000000001",
    "https://example.org/photo?phone_number=91000000001",
    "https://example.org/photo?numeroTelefone=91000000001",
    "https://example.org/photo?telefone1=91000000001",
    "https://example.org/photo?whatsappNumber=91000000001",
    "https://example.org/photo?mobile=91000000001",
    "https://example.org/photo?cel=91000000001",
  ])('gives a photo no link for the compound name in "%s"', (link) => {
    const { file } = read(
      {
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(MORE_PHOTOS, {
          Place: "Praia de exemplo",
          Status: "Ready",
          "File name": "a.png",
          "What it shows": "A praia",
          "Author's credit": "Fotógrafa de exemplo",
          "Permission on": "2026-12-19",
          "No recognizable person": "1",
          "Page link": link,
        }),
      },
      TODAY,
      { "a.png": png(1, 1) },
    );
    expect(file.places[0]).toHaveProperty("photos");
    expect(JSON.stringify(file)).not.toContain("91000000001");
  });

  it.each([
    "https://example.org/photo?hotelId=91000000001",
    "https://example.org/photo?telegram=91000000001&intel=91000000001",
  ])('keeps the "Page link" %s, which names no phone', (link) => {
    const { file } = read(
      {
        Places: table(PLACE_HEADINGS, place()),
        Photos: table(MORE_PHOTOS, {
          Place: "Praia de exemplo",
          Status: "Ready",
          "File name": "a.png",
          "What it shows": "A praia",
          "Author's credit": "Fotógrafa de exemplo",
          "Permission on": "2026-12-19",
          "No recognizable person": "1",
          "Page link": link,
        }),
      },
      TODAY,
      { "a.png": png(1, 1) },
    );
    expect(JSON.stringify(file)).toContain(link);
  });

  it('takes no holiday from typed digits, such as "46399"', () => {
    const { file, notes } = read({
      Boats: typed(priced({ Holidays: "46399" }), {
        [at4(EXTRAS, "Holidays")]: "text",
      }),
    });
    expect(file.boats[0]?.fares).not.toHaveProperty("holidayDates");
    expect(file.boats[0]?.fares).not.toHaveProperty("holidayCoverage");
    expect(notes).toContain(
      `${where}its holiday "46399" can't be read. Write "25 Dec", "25 Dec 2026" or 2026-12-25`,
    );
  });

  it("takes no date from typed digits in any date cell", () => {
    const { left } = read(
      {
        Places: table(PLACE_HEADINGS, place({ "Checked on": "46022" })),
        Boats: table(
          BOAT_HEADINGS,
          boat({ "Valid from": "46022", "Valid until": "46399" }),
        ),
        Photos: table(MORE_PHOTOS, {
          Place: "Praia de exemplo",
          Status: "Ready",
          "Permission on": "46022",
          "No recognizable person": "1",
        }),
      },
      TODAY,
    );
    expect(left).toEqual([
      'Places row 4, Praia de exemplo: "Checked on" isn\'t a date',
      'Boats row 4, Belém (exemplo): "Valid from" and "Valid until" isn\'t a date',
      'Photos row 4, Praia de exemplo: "Permission on" isn\'t a date, so the photo stays out',
    ]);
  });

  it.each([
    ["Places", "How to get there", PLACE_HEADINGS, place],
    ["Boats", "Exceptions", BOAT_HEADINGS, boat],
  ] as const)(
    'leaves out a %s row whose "%s" holds a formula without a result',
    (name, heading, headings, row) => {
      const cells: Record<string, string> = row();
      delete cells[heading];
      const { file, left } = read({
        [name]: typed(table([...headings], cells), {
          [at4([...headings], heading)]: "unsaved",
        }),
      });
      expect([...file.places, ...file.boats]).toEqual([]);
      expect(left).toEqual([
        expect.stringContaining(
          `its "${heading}" cell holds a formula without a result: open the spreadsheet, save it again, or write the value`,
        ),
      ]);
    },
  );

  it("names a formula without a result in the cell that names the row", () => {
    const cells: Record<string, string> = place();
    delete cells.Name;
    const { left } = read({
      Places: typed(table(PLACE_HEADINGS, cells), { A4: "unsaved" }),
    });
    expect(left).toEqual([
      'Places row 4: its "Name" cell holds a formula without a result: open the spreadsheet, save it again, or write the value',
    ]);
  });

  const tip = (text: string) =>
    read({
      Places: table([...PLACE_HEADINGS, "Tips"], place({ Tips: text })),
    }).file.places[0];

  it.each([
    "Ligue 91 0000-\n0001",
    "Ligue 91\n0000 0001",
    "Ligue 91 23.12 3456",
    "Ligue (91) 23.12 3456",
    "Ligue 91 - 23.12 - 3456",
    "Ligue 91 12.34 18.12",
    "Ligue 9123 18.12 45",
  ])('leaves out "Tips" with the phone in "%s"', (text) => {
    expect(tip(text)).not.toHaveProperty("tips");
  });

  it.each([
    "Seg 08:00-12:00\nTer 13:00-18:00",
    "08:00 12:00 17:30",
    "Saídas: 08:00, 12:00, 17:30.",
    "Aberto 08:00-18:00, 7 dias",
    "08:00 - 12:00\n13:00 - 18:00",
  ])('keeps "Tips" with opening hours: "%s"', (text) => {
    expect(tip(text)).toHaveProperty("tips");
  });

  it('reads "cartões" as card in "How to pay"', () => {
    const { file } = read({
      Boats: table(
        EXTRAS,
        boat({ "How to pay": "Dinheiro, cartão e cartões" }),
      ),
    });
    expect(file.boats[0]).toHaveProperty("payments", ["cash", "card"]);
    const plural = read({
      Boats: table(EXTRAS, boat({ "How to pay": "Aceita cartões" })),
    });
    expect(plural.file.boats[0]).toHaveProperty("payments", ["card"]);
  });
});
