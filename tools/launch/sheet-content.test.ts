// The spreadsheet as the content file. Every name, place and number here is made up.
import { describe, expect, it } from "vitest";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content";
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

const read = (tabs: Record<string, Sheet> = {}) => {
  const { content, ...said } = contentFromSheet(workbook(tabs));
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
    const checked = (text: string) =>
      read({ Places: table(PLACE_HEADINGS, place({ "Checked on": text })) })
        .file.places[0]?.checkedAt;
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
      'Places row 7, Pier de exemplo: its Location "perto do trapiche" can\'t be read. Write it as "lat, lng"',
      "Places row 8, Longe de exemplo: its location isn't on the island",
      'Places row 9, Sítio de exemplo: "Checked on" isn\'t a date',
      "Places row 10, Praia de exemplo: its slug is the same as row 4's, which is kept",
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
      expect(notes).toEqual([]);
    }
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

  it("say when a boat has no page or map link, and give it cotiju.app", () => {
    const { file, notes } = read({
      Boats: table(BOAT_HEADINGS, boat({ "Page or map link": "" })),
    });
    expect(file.boats[0]?.sourceUrl).toBe("https://cotiju.app/");
    expect(notes).toEqual([
      "Boats row 4, Belém (exemplo): its page or map link is empty, so the file says https://cotiju.app/",
    ]);
  });

  it("tell two boats on one route apart by their operator", () => {
    const { file, left } = read({
      Boats: table(
        BOAT_HEADINGS,
        boat(),
        boat({ Operator: "Lancha de exemplo" }),
        boat({ Operator: "Lancha de exemplo" }),
      ),
    });
    expect(file.boats.map((row) => row.slug)).toEqual([
      "belem-exemplo-cotijuba-exemplo",
      "belem-exemplo-cotijuba-exemplo-lancha-de-exemplo",
    ]);
    expect(left).toEqual([
      "Boats row 6, Belém (exemplo): its slug is the same as row 5's, which is kept",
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
/** A Ready driver who said yes. No real line has the area code 00. */
const driver = (cells: Record<string, string> = {}) => ({
  "Driver's name": "Condutor de exemplo",
  Status: "Ready",
  Vehicle: "Moto",
  Phone: "00 00000-0001",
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
      phone: "+55 00 00000-0001",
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
      drivers({ Phone: "+55 00 00000-0001", "Starting price": "R$ 12,50" }),
    ).toMatchObject({
      phone: "+55 00 00000-0001",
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
    ]);
  });
});

describe("values that are easy to misread", () => {
  it("never repeats a number pasted into a driver's Status or Vehicle", () => {
    const number = "+55 00 00000-0003";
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
        boat({ Exceptions: "25 Dec 2027: no boats" }),
      ),
    });
    expect(file.boats).toEqual([]);
    expect(left.join()).toContain("is outside 2026-12-01 to 2027-03-31");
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
