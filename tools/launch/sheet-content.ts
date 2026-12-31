// The owner's spreadsheet as the content file: its tabs become the places,
// the boats and the moto-taxi drivers. A Ready row with something this can't
// read is left out and named; nothing is guessed.
import {
  CATEGORY_IDS,
  isBlank,
  PLACE_OFFERS,
  WEEKDAYS,
} from "../../packages/core/src/index.ts";
import type { PlaceOffer, Weekday } from "../../packages/core/src/index.ts";
import { checkedPlaceSchema } from "../../packages/contracts/src/checked-content.ts";
import {
  driverAreaSchema,
  driverPriceSchema,
  servicePhoneSchema,
} from "../../packages/contracts/src/local-service.ts";
import type { Workbook } from "./xlsx.ts";

export interface FromSheet {
  content: unknown;
  /** The rows that aren't in the content, each with its reason. */
  left: string[];
  /** What is in the content but needs a look. */
  notes: string[];
}

/** Two headings are the same when they differ only in case or in the kind of apostrophe. */
const key = (text: string) => text.trim().toLowerCase().replaceAll("’", "'");

/** Text to find words in: lower case, without accents. */
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();

/** "Praia de Exemplo" as "praia-de-exemplo"; "" when no letter or digit is left. */
function slugify(text: string): string {
  return plain(text)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Whether YYYY-MM-DD is a day of the calendar. */
function realDate(text: string): boolean {
  const ms = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(text);
}

/** An Excel serial number ("45292" is 2024-01-01) or YYYY-MM-DD, as YYYY-MM-DD. */
function date(text: string): string | undefined {
  const value = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return realDate(value) ? value : undefined;
  }
  if (!/^\d+(\.\d+)?$/.test(value)) return undefined;
  const serial = Number(value);
  // After the year 9999. A clock on its last day is still that day.
  if (Math.floor(serial) > 2_958_465) return undefined;
  // Day 1 is 1900-01-01. Excel counts a 29 February 1900 that never was.
  const day = new Date(
    Date.UTC(1899, 11, serial < 60 ? 31 : 30) + Math.floor(serial) * 86_400_000,
  )
    .toISOString()
    .slice(0, 10);
  // An earlier day is a number in the wrong cell, such as a year on its own.
  return day >= "2020-01-01" ? day : undefined;
}

/** Today in Belém, as YYYY-MM-DD: the site's day, whatever this computer's clock says. */
function todayInBelem(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Belem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const said = (type: Intl.DateTimeFormatPart["type"]) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${said("year")}-${said("month")}-${said("day")}`;
}

/** What an expression captured, or "" when it captured nothing. */
const group = (match: RegExpMatchArray | null, n: number) => match?.[n] ?? "";

/** "7:00" as "07:00". */
function time(text: string): string | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match || Number(group(match, 1)) > 23 || Number(group(match, 2)) > 59) {
    return undefined;
  }
  return `${group(match, 1).padStart(2, "0")}:${group(match, 2)}`;
}

/** A clock as a driver says it: "7h", "18h30" or "08:00", as "07:00". */
function clock(text: string): string | undefined {
  return time(text.replace(/^(\d{1,2})h$/, "$1:00").replace("h", ":"));
}

type Spot = { lat: number; lng: number };

/** Cotijuba, with room around it for a point written by hand. */
const ISLAND = { lat: [-1.32, -1.18], lng: [-48.62, -48.48] } as const;

/** "lat, lng" as read. Whether it's on the island is for the caller to say. */
function spot(text: string): Spot | undefined {
  const match = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(text.trim());
  return match ? { lat: Number(match[1]), lng: Number(match[2]) } : undefined;
}

const onIsland = ({ lat, lng }: Spot) =>
  lat >= ISLAND.lat[0] &&
  lat <= ISLAND.lat[1] &&
  lng >= ISLAND.lng[0] &&
  lng <= ISLAND.lng[1];

// osm.org is OpenStreetMap's own short address.
const OPENSTREETMAP =
  /^https?:\/\/(?:(?:www\.)?openstreetmap\.org|(?:www\.)?osm\.org)\//i;

/** Whose terms a visitor may reuse the content under. */
const licence = (link: string) =>
  OPENSTREETMAP.test(link.trim())
    ? "© colaboradores do OpenStreetMap (ODbL)"
    : "Direitos reservados";

interface Tab {
  name: string;
  /** The headings by which the columns are found: the ones this command reads. */
  headings: string[];
  /** The letter of the column whose row 1 says this. */
  column(heading: string): string;
  /** The rows from 2 on. Rows 2 and 3 hold the hint and the example; the data starts at 4. */
  rows: [number, Record<string, string>][];
}

/** A tab whose columns are found by the text of their heading, not by their letter. */
function tab(workbook: Workbook, name: string, headings: string[]): Tab {
  const sheet = workbook.get(name);
  if (!sheet) throw new Error(`the spreadsheet has no ${name} tab`);
  const columns = new Map(
    Object.entries(sheet.get(1) ?? {}).map(([letter, text]) => [
      key(text),
      letter,
    ]),
  );
  for (const heading of headings) {
    if (!columns.has(key(heading))) {
      throw new Error(`the ${name} tab has no column headed "${heading}"`);
    }
  }
  return {
    name,
    headings,
    column: (heading) => columns.get(key(heading)) ?? "",
    rows: [...sheet].filter(([number]) => number >= 2),
  };
}

interface Lists {
  /** Why each row is left out, with its row's number so the lines can follow the rows. */
  left: [number, string][];
  notes: string[];
}

/** A tab's lines in the order of its rows. */
function lines({ left }: Lists): string[] {
  return left.sort(([one], [other]) => one - other).map(([, line]) => line);
}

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

/** Text the owner is shown again, unless it may hold someone's phone number. */
const shown = (text: string) =>
  text.replace(/\D/g, "").length < 6 ? text : "a number";

interface Ready {
  /** The row's number in the spreadsheet, and the name that names it. */
  number: number;
  name: string;
  /** The text of the cell under this heading; "" when the cell is empty. */
  get(heading: string): string;
  /** Say why the row is left out. It gives an empty list, so a caller can return it. */
  left(reason: string): never[];
  /** Say what to look at, in a row that is used. */
  note(reason: string): void;
}

/**
 * The Ready rows of a tab, by the column that names them. A row that says
 * Ready with no name, or with an error in a cell this command reads, is left
 * out and named. A row with another status is left out with that status; one
 * with no name isn't looked at. Rows 2 and 3, the hint and the example, never
 * go in: one that says Ready is left out and named too.
 */
function ready(tab: Tab, nameHeading: string, out: Lists): Ready[] {
  const list: Ready[] = [];
  for (const [number, row] of tab.rows) {
    const status = row[tab.column("Status")] ?? "";
    if (number < 4) {
      if (status === "Ready") {
        out.left.push([
          number,
          `${tab.name} row ${number}: it says Ready, but data starts at row 4, so move it down`,
        ]);
      }
      continue;
    }
    const name = (row[tab.column(nameHeading)] ?? "").trim();
    if (name === "") {
      if (status === "Ready") {
        const line = `${tab.name} row ${number}: it has no ${nameHeading}`;
        out.left.push([number, line]);
      }
      continue;
    }
    const at = `${tab.name} row ${number}, ${shown(name)}`;
    if (status !== "Ready") {
      out.left.push([number, `${at}: ${shown(status) || "no status"}`]);
      continue;
    }
    // What the Notes say never reaches the content, so an error there is nothing.
    const error = tab.headings
      .filter((heading) => heading !== "Notes")
      .map(
        (heading) =>
          [heading, (row[tab.column(heading)] ?? "").trim()] as const,
      )
      .find(([, text]) => ERRORS.includes(text));
    if (error) {
      out.left.push([
        number,
        `${at}: its "${error[0]}" cell holds the error ${error[1]}`,
      ]);
      continue;
    }
    list.push({
      number,
      name,
      get: (heading) => row[tab.column(heading)] ?? "",
      left: (reason) => {
        out.left.push([number, `${at}: ${reason}`]);
        return [] as never[];
      },
      note: (reason) => out.notes.push(`${at}: ${reason}`),
    });
  }
  return list;
}

const EDGE = { before: "(?<![\\p{L}\\p{N}])", after: "(?![\\p{L}\\p{N}])" };

/** A word, or a few words, each as a whole word: "bar" isn't the start of "barco". */
function wholeWord(words: string[]): RegExp {
  const any = words.map((word) => word.replaceAll(" ", "\\s+")).join("|");
  return new RegExp(`${EDGE.before}(?:${any})${EDGE.after}`, "u");
}

/** What a "What's there" text may call each offer. */
const OFFER_WORDS: Record<PlaceOffer, string[]> = {
  food: [
    "restaurante",
    "restaurantes",
    "refeicao",
    "refeicoes",
    "almoco",
    "petiscos",
    "comida",
    "lanches",
    "cafe da manha",
  ],
  drinks: ["bar", "bares", "bebidas"],
  toilets: ["banheiro", "banheiros"],
  shower: ["chuveiro", "chuveiros", "ducha", "duchas"],
  shade: ["sombra"],
  parking: ["estacionamento"],
  stay: [
    "quartos",
    "suites",
    "chale",
    "chales",
    "cabana",
    "cabanas",
    "camping",
    "hospedagem",
  ],
  wheelchair: ["cadeirante", "cadeirantes", "cadeira de rodas"],
  card: ["cartao"],
  pix: ["pix"],
};
const OFFER = Object.fromEntries(
  PLACE_OFFERS.map((offer) => [offer, wholeWord(OFFER_WORDS[offer])]),
) as Record<PlaceOffer, RegExp>;

// A bathroom of one's own isn't one visitors may use.
const PRIVATE_TOILET = new RegExp(
  `${EDGE.before}banheiros?\\s+privativos?${EDGE.after}`,
  "gu",
);

/** The offers a "What's there" text names, each once, in the list's order. */
function offers(text: string): PlaceOffer[] {
  const said = plain(text).replace(PRIVATE_TOILET, "");
  return PLACE_OFFERS.filter((offer) => OFFER[offer].test(said));
}

/**
 * A text that still has to be checked says so, in every cell that reaches the
 * content. The Notes never do, so they keep the words of their own note.
 */
const UNCONFIRMED = wholeWord([
  "confirmar",
  "confirme",
  "conferir",
  "verificar",
  "verifique",
  "pendente",
  "pendentes",
  "a definir",
]);
/** The cells a question may be written in ("Tem chuveiro?"): a "?" in one says as much. */
const ASKS = ["What's there", "How to pay", "Starting price"];
const unconfirmed = (text: string, heading = "") =>
  UNCONFIRMED.test(plain(text)) ||
  /^\s*\?[\s?]*$/.test(text) ||
  (ASKS.includes(heading) && text.includes("?"));
const ASKS_TO_CONFIRM = wholeWord(["confirmar", "confirme", "conferir"]);

/** The note that says a field isn't used because it isn't checked yet. */
const uncheckedNote = (heading: string) =>
  `"${heading}" is left out: it is not checked yet`;

/** The note that says a cell visitors read holds a number, which may be someone's. */
const numberNote = (heading: string) =>
  `"${heading}" holds a number that visitors will see, so check that its owner agreed`;

/** Adds that note for each of these cells that holds a number, and for a link to a WhatsApp chat. */
function noteNumbers({ get, note }: Ready, headings: string[]): void {
  for (const heading of headings) {
    if (shown(get(heading)) !== get(heading)) note(numberNote(heading));
  }
  // Other links may hold long numbers, such as a map's, that are nobody's.
  if (WHATSAPP.test(get("Page or map link").trim())) {
    note(numberNote("Page or map link"));
  }
}
const WHATSAPP = /^https?:\/\/(?:wa\.me|(?:[a-z]+\.)?whatsapp\.com)\//i;

/** The note that says which words the site shows for a cell's text. */
const readAs = (heading: string, words: string[]) =>
  `"${heading}" is read as: ${words.join(", ")}`;

/** The first of these cells that still has to be confirmed, or "" when none does. */
const pending = (get: Ready["get"], headings: string[]) =>
  headings.find((heading) => unconfirmed(get(heading))) ?? "";

/** What says that such a cell keeps a whole row out. */
const uncheckedCell = (heading: string, whose: string, row: string) =>
  `${whose} "${heading}" isn't checked yet, so the ${row} stays out`;

/** What says that a day is after the day the spreadsheet is read. */
const afterToday = (heading: string, day: string, today: string) =>
  `"${heading}" (${day}) is after today (${today})`;

/** A text that says what there isn't ("sem banheiro") tells nothing about what there is. */
const DENIES = wholeWord([
  "sem",
  "nao",
  "nem",
  "nenhum",
  "nenhuma",
  "nunca",
  "falta",
  "exceto",
]);

/** What is closed ("banheiro fechado", "em obras") says what there isn't too. */
const CLOSED = wholeWord([
  "fechado",
  "fechada",
  "fechados",
  "fechadas",
  "em obras",
  "em manutencao",
  "em construcao",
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
]);

/** An http or https link, as the contract for a place or a boat takes it. */
const isWebLink = (text: string) =>
  checkedPlaceSchema.shape.sourceUrl.safeParse(text).success;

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

function places(
  tab: Tab,
  out: Lists,
  names: Set<string>,
  today: string,
): Record<string, unknown>[] {
  // The slug of each place, by the row that keeps it.
  const taken = new Map<string, number>();
  return ready(tab, "Name", out).flatMap((row) => {
    const { get, name, number, left, note } = row;
    const waiting = pending(get, ["Name", "Description", "Who confirmed it"]);
    if (waiting) return left(uncheckedCell(waiting, "its", "place"));
    const slug = slugify(name);
    const first = taken.get(slug);
    if (slug === "") {
      return left("its name has no letter or digit, so it has no slug");
    }
    if (first !== undefined) {
      return left(`its slug is the same as row ${first}'s, which is kept`);
    }
    const type = get("Type").trim().toLowerCase();
    if (!(CATEGORY_IDS as readonly string[]).includes(type)) {
      return left(
        `its Type "${shown(type)}" isn't one of: ${CATEGORY_IDS.join(", ")}`,
      );
    }
    const where = spot(get("Location"));
    // A location is a pair of long numbers, so its cell is never repeated.
    if (!where) {
      return left('its Location can\'t be read. Write it as "lat, lng"');
    }
    if (!onIsland(where)) return left("its location isn't on the island");
    const checkedAt = date(get("Checked on"));
    if (!checkedAt) return left('"Checked on" isn\'t a date');
    if (checkedAt > today) {
      return left(afterToday("Checked on", checkedAt, today));
    }
    // What a launch needs of each place, before the row takes its slug.
    const description = get("Description").trim();
    if (isBlank(description)) return left("its Description is empty");
    const who = get("Who confirmed it").trim();
    if (isBlank(who)) return left('"Who confirmed it" is empty');
    // Visitors see who confirmed a place, so a number there may be someone's.
    if (shown(who) !== who) {
      return left('"Who confirmed it" holds a number, so the place stays out');
    }
    const link = get("Page or map link").trim();
    if (!isWebLink(link)) {
      return left(
        link === ""
          ? '"Page or map link" is empty'
          : `its "Page or map link" "${shown(link)}" isn't an http or https link`,
      );
    }
    taken.set(slug, number);
    names.add(name);

    // What visitors read is used even when it holds a number: the note says so.
    noteNumbers(row, ["Name", "Description"]);
    const how = get("How to get there").trim();
    const there = get("What's there").trim();
    const denied = DENIES.test(plain(there)) || CLOSED.test(plain(there));
    const offered =
      there !== "" && !unconfirmed(there, "What's there") && !denied
        ? offers(there)
        : [];
    if (how !== "" && unconfirmed(how)) {
      note(uncheckedNote("How to get there"));
    } else if (shown(how) !== how) {
      note(numberNote("How to get there"));
    }
    if (there !== "" && unconfirmed(there, "What's there")) {
      note(uncheckedNote("What's there"));
    } else if (denied) {
      note(
        "\"What's there\" says what there isn't, so it has no offers. Write only what there is",
      );
    } else if (there !== "" && offered.length === 0) {
      note(
        `nothing in "What's there" is known, so it has no offers: ${shown(there)}`,
      );
    } else if (offered.length > 0) {
      // The site shows the offers, not the text, so the text is shown beside them.
      note(
        `${readAs("What's there", offered)}. The cell says: ${shown(there)}`,
      );
    }
    // What the Notes say never reaches the content, not even here.
    if (ASKS_TO_CONFIRM.test(plain(get("Notes")))) {
      note("its Notes still ask to confirm something");
    }
    return [
      {
        slug,
        category: type,
        location: where,
        content: {
          "pt-BR": {
            name,
            summary: description,
            machineTranslated: false,
          },
        },
        ...(offered.length > 0 ? { offers: offered } : {}),
        ...(how !== "" && !unconfirmed(how)
          ? { howToGetThere: { "pt-BR": how } }
          : {}),
        source: who,
        sourceUrl: link,
        checkedAt,
        license: licence(link),
      },
    ];
  });
}

/** Each weekday, and the heading of its column of ticks. */
const DAYS: [Weekday, string][] = WEEKDAYS.map((day) => [
  day,
  day.charAt(0).toUpperCase() + day.slice(1),
]);

/** The months as an exception writes them: English or Portuguese, short or in full. */
const MONTHS = new Map<string, number>(
  [
    ["jan", "january", "janeiro"],
    ["feb", "fevereiro"],
    ["mar", "march", "marco"],
    ["apr", "abril"],
    ["may", "maio"],
    ["jun", "june", "junho"],
    ["jul", "july", "julho"],
    ["aug", "agosto"],
    ["sep", "set", "september", "setembro"],
    ["oct", "out", "october", "outubro"],
    ["nov", "november", "novembro"],
    ["dec", "dez", "december", "dezembro"],
  ].flatMap((names, month) => names.map((name) => [name, month + 1] as const)),
);

const pad = (number: number) => String(number).padStart(2, "0");

/** YYYY-MM-DD when that day is on the calendar. */
function dayIn(year: number, month: number, day: number): string | undefined {
  const text = `${year}-${pad(month)}-${pad(day)}`;
  return realDate(text) ? text : undefined;
}

type Exception =
  | { date: string; kind: "cancelled" }
  | { date: string; kind: "added"; departures: string[] };

/** An exception, and the entry of the Exceptions cell it was read from. */
type Reading = { exception: Exception; written: string };

/**
 * A boat's exceptions, one per line or after a semicolon: "25 Dec: no boats"
 * or "25 Dec: 08:00, 10:00". A date without its year takes the one year that
 * falls from `from` to `until`. `problem` says why one couldn't be read.
 */
function exceptions(
  text: string,
  from: string,
  until: string,
): { list: Reading[]; problem?: string } {
  const list: Reading[] = [];
  // One entry that can't be read leaves the whole boat out.
  const problem = (why: string) => ({ list: [] as Reading[], problem: why });
  for (const written of text
    .split(/[;\n]/)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "")) {
    const unreadable = () =>
      problem(
        `its exception "${shown(written)}" can't be read. Write "25 Dec: no boats" or "25 Dec: 08:00, 10:00"`,
      );
    const match = /^(\d{1,2}) ([a-z]+)(?: (\d{4}))?: (.+)$/.exec(
      plain(written),
    );
    const month = match && MONTHS.get(group(match, 2));
    if (!match || !month) return unreadable();
    // What the entry says of its day is read first: an example below repeats
    // it. From here the entry is a day and its times, so it can hold no phone
    // number, and a problem with its day names it as written.
    const rest = group(match, 4).trim();
    const parts = rest.split(",");
    const times = parts
      .map((part) => time(part))
      .filter((moment): moment is string => moment !== undefined);
    if (
      rest !== "no boats" &&
      (times.length === 0 || times.length !== parts.length)
    ) {
      return unreadable();
    }
    const day = Number(group(match, 1));
    // The day and month as written, for when the owner has to add the year.
    const dayAndMonth = written.replace(
      /^(\d{1,2}\s+[^\s:]+)(?:\s+\d{4})?\s*:[\s\S]*$/,
      "$1",
    );
    let date: string | undefined;
    if (group(match, 3) !== "") {
      date = dayIn(Number(group(match, 3)), month, day);
      if (!date) {
        return problem(
          `its exception "${written}" isn't a day of the calendar`,
        );
      }
      if (date < from || date > until) {
        return problem(
          `its exception "${written}" is outside ${from} to ${until}`,
        );
      }
    } else {
      const inside: string[] = [];
      for (
        let year = Number(from.slice(0, 4));
        year <= Number(until.slice(0, 4));
        year++
      ) {
        const candidate = dayIn(year, month, day);
        if (
          candidate !== undefined &&
          candidate >= from &&
          candidate <= until
        ) {
          inside.push(candidate);
        }
      }
      if (inside.length === 0) {
        return problem(
          `its exception "${written}" is outside ${from} to ${until}`,
        );
      }
      if (inside.length > 1) {
        return problem(
          `its exception "${written}" is in two years from ${from} to ${until}. Write the year, as "${dayAndMonth} ${inside.at(-1)?.slice(0, 4)}: ${rest}"`,
        );
      }
      const [only] = inside;
      if (!only) return unreadable();
      date = only;
    }
    list.push({
      written,
      exception:
        rest === "no boats"
          ? { date, kind: "cancelled" }
          : { date, kind: "added", departures: [...new Set(times)].sort() },
    });
  }
  return { list };
}

/** The weekday of a day of the calendar, which is the same in every clock. */
const weekday = (date: string): Weekday =>
  WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7] as Weekday;

/**
 * Whether an exception with times adds to the usual ones: the boat runs on
 * that weekday, and no entry of the cell says no boats for that day.
 */
const addsToUsual = (exception: Exception, list: Reading[], days: Weekday[]) =>
  exception.kind === "added" &&
  days.includes(weekday(exception.date)) &&
  !list.some(
    ({ exception: { date, kind } }) =>
      kind === "cancelled" && date === exception.date,
  );

const BOAT_HEADINGS = [
  "From",
  "Status",
  "To",
  "Operator",
  ...DAYS.map(([, heading]) => heading),
  "Departure times",
  "Valid from",
  "Valid until",
  "Exceptions",
  "Who confirmed it",
  "Page or map link",
  "Checked on",
];

const NO_PAGE = "https://cotiju.app/";

function boats(tab: Tab, out: Lists, today: string): Record<string, unknown>[] {
  const taken = new Map<string, number>();
  // The row that keeps each route, operator and start date: the site keeps
  // one timetable for the three of them.
  const timetables = new Map<string, number>();
  return ready(tab, "From", out).flatMap((row) => {
    const { get, name, number, left, note } = row;
    const waiting = pending(get, [
      "From",
      "To",
      "Operator",
      "Departure times",
      // With its exceptions left out, a boat would sail on a day it says no boats.
      "Exceptions",
      "Who confirmed it",
    ]);
    if (waiting) return left(uncheckedCell(waiting, "its", "boat"));
    const to = get("To").trim();
    const operator = get("Operator").trim();
    const days: Weekday[] = [];
    for (const [day, heading] of DAYS) {
      const tick = get(heading).trim();
      if (tick === "1") days.push(day);
      else if (tick !== "" && tick !== "0") {
        return left(
          `its ${heading} cell says "${shown(tick)}": tick it with 1 or leave 0`,
        );
      }
    }
    if (days.length === 0) return left("no day is ticked");
    const written = get("Departure times")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "");
    const times = written
      .map((part) => time(part))
      .filter((moment): moment is string => moment !== undefined);
    if (times.length === 0 || times.length !== written.length) {
      return left(
        '"Departure times" isn\'t a list of times such as 7:00, 11:30',
      );
    }
    const validFrom = date(get("Valid from"));
    const validUntil = date(get("Valid until"));
    const checkedAt = date(get("Checked on"));
    if (!validFrom || !validUntil || !checkedAt) {
      const bad = ["Valid from", "Valid until", "Checked on"].filter(
        (heading) => !date(get(heading)),
      );
      return left(
        `${bad.map((heading) => `"${heading}"`).join(" and ")} isn't a date`,
      );
    }
    if (validUntil < validFrom) {
      return left(
        `its Valid until (${validUntil}) is before its Valid from (${validFrom})`,
      );
    }
    // Valid from and Valid until may still be to come; Checked on may not.
    if (checkedAt > today) {
      return left(afterToday("Checked on", checkedAt, today));
    }
    const { list, problem } = exceptions(
      get("Exceptions"),
      validFrom,
      validUntil,
    );
    if (problem) return left(problem);
    // What a launch needs of each boat, before the row takes its slug.
    if (isBlank(to)) return left("its To is empty");
    if (isBlank(operator)) return left("its Operator is empty");
    const who = get("Who confirmed it").trim();
    if (isBlank(who)) return left('"Who confirmed it" is empty');
    // Visitors see who confirmed a boat, so a number there may be someone's.
    if (shown(who) !== who) {
      return left('"Who confirmed it" holds a number, so the boat stays out');
    }
    const link = get("Page or map link").trim();
    if (link !== "" && !isWebLink(link)) {
      return left(
        `its "Page or map link" "${shown(link)}" isn't an http or https link`,
      );
    }
    const timetable = JSON.stringify([name, to, operator, validFrom]);
    const same = timetables.get(timetable);
    if (same !== undefined) {
      return left(
        `its route, operator and start date are the same as row ${same}'s, which is kept`,
      );
    }
    // Two boats can run one route. The operator then tells their slugs apart,
    // and the start date two timetables of one operator.
    const full = slugify(`${name} ${to} ${operator} ${validFrom}`);
    let slug =
      [
        slugify(`${name} ${to}`),
        slugify(`${name} ${to} ${operator}`),
        full,
      ].find((option) => !taken.has(option)) ?? full;
    if (slug === "") {
      return left("its names have no letter or digit, so it has no slug");
    }
    // Two names that a slug writes the same way get a number at the end.
    for (let n = 2; taken.has(slug); n++) slug = `${full}-${n}`;
    taken.set(slug, number);
    timetables.set(timetable, number);

    // A timetable ends on its Valid until: from the next day the site shows no departures.
    if (validUntil < today) {
      note(
        `its Valid until (${validUntil}) is before today (${today}), so the site shows no departures`,
      );
    }
    // What visitors read is used even when it holds a number: the note says so.
    noteNumbers(row, ["From", "To", "Operator"]);
    for (const { exception, written } of list) {
      if (addsToUsual(exception, list, days)) {
        note(
          `its exception "${written}" adds to the usual times, which still run that day. To replace them, write "25 Dec: no boats; 25 Dec: 08:00, 10:00"`,
        );
      }
    }
    if (link === "")
      note(`its page or map link is empty, so the file says ${NO_PAGE}`);
    return [
      {
        slug,
        from: name,
        to,
        operator,
        days,
        departures: [...new Set(times)].sort(),
        exceptions: list.map(({ exception }) => exception),
        validFrom,
        validUntil,
        source: who,
        sourceUrl: link || NO_PAGE,
        checkedAt,
        license: licence(link),
      },
    ];
  });
}

/** A weekday as a driver writes it: "seg", "sabado" or "sexta-feira". */
const DRIVER_WORDS: [string[], Weekday][] = [
  [["seg", "segunda"], "mon"],
  [["ter", "terca"], "tue"],
  [["qua", "quarta"], "wed"],
  [["qui", "quinta"], "thu"],
  [["sex", "sexta"], "fri"],
  [["sab", "sabado"], "sat"],
  [["dom", "domingo"], "sun"],
];
const DRIVER_DAYS = new Map<string, Weekday>(
  DRIVER_WORDS.flatMap(([names, day]) => [
    ...names.map((name) => [name, day] as const),
    [`${names[1]}-feira`, day] as const,
  ]),
);

/**
 * A driver's hours as { days, from, until }: "Todos os dias, 7h às 19h",
 * "Seg a sáb, 7h às 18h30", "Sex, sáb e dom, 08:00 às 17:00".
 */
function hours(text: string): Record<string, unknown> | undefined {
  const said = plain(text.trim());
  const range = /(\d{1,2}(?::|h)\d{0,2}) as (\d{1,2}(?::|h)\d{0,2})$/.exec(
    said,
  );
  if (!range) return undefined;
  const from = clock(group(range, 1));
  const until = clock(group(range, 2));
  const when = said.slice(0, range.index).replace(/[\s,]+$/, "");
  const found = new Set<Weekday>();
  if (/^todos? (os )?dias?( da semana)?$/.test(when)) {
    WEEKDAYS.forEach((day) => found.add(day));
  } else {
    for (const item of when.split(/,| e /)) {
      const ends = item
        .trim()
        .split(/\s+a\s+/)
        .map((word) => DRIVER_DAYS.get(word.trim()));
      if (ends.length === 0 || ends.length > 2 || ends.some((day) => !day)) {
        return undefined;
      }
      // "seg a sex" runs from the first day to the second.
      const [start, end = start] = ends as [Weekday, Weekday?];
      const first = WEEKDAYS.indexOf(start);
      const last = WEEKDAYS.indexOf(end);
      if (first > last) return undefined;
      WEEKDAYS.slice(first, last + 1).forEach((day) => found.add(day));
    }
  }
  const days = WEEKDAYS.filter((day) => found.has(day));
  if (days.length === 0 || !from || !until) return undefined;
  return { days, from, until };
}

/** An amount in reais as a text writes it: "R$ 15" or "R$ 12,50". */
const AMOUNT = /R\$\s*(\d[\d.,]*)/gi;

/**
 * The lowest amount in reais a text names, because a starting price is its
 * cheapest: "R$ 15", "R$ 12,50", "R$ 1.200,50", "Vila R$ 20, centro R$ 10".
 */
function price(text: string): number | undefined {
  let lowest: number | undefined;
  for (const [, written = ""] of text.matchAll(AMOUNT)) {
    const said = written.replace(/[.,]+$/, "");
    const amount = /^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(said)
      ? Number(said.replaceAll(".", "").replace(",", "."))
      : /^\d+\.\d{1,2}$/.test(said)
        ? Number(said)
        : undefined;
    if (amount === undefined) return undefined;
    if (amount > 0 && (lowest === undefined || amount < lowest)) {
      lowest = amount;
    }
  }
  return lowest;
}

/** An amount in reais as a driver writes it: "R$ 10", "R$ 12,50", "R$ 1.200,50". */
const inReais = (amount: number) =>
  `R$ ${amount.toLocaleString("pt-BR", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;

const PAYMENTS = [
  ["dinheiro", "cash"],
  ["pix", "pix"],
  ["cartao", "card"],
] as const;
const PAYMENT_WORDS = PAYMENTS.map(
  ([word, payment]) => [wholeWord([word]), payment] as const,
);

/** What a "How to pay" text names, in the file's order. */
function payments(text: string): string[] {
  const said = plain(text);
  return PAYMENT_WORDS.filter(([word]) => word.test(said)).map(
    ([, payment]) => payment,
  );
}

/**
 * A phone number as the file writes it, with its country's code. Without
 * "+", 10 or 11 digits are Brazil's, and 12 or 13 digits that start with 55
 * have the code already. After "+55" there must be 10 or 11 digits. None of
 * Brazil's numbers starts with 0, because its area codes start with 1 to 9.
 * A number with another country's code stays as it is.
 */
function phone(text: string): string | undefined {
  const digits = text.replaceAll(/\D/g, "");
  const local = (count: string) =>
    (count.length === 10 || count.length === 11) && !count.startsWith("0");
  if (!text.startsWith("+")) {
    if (local(digits)) return `+55 ${text}`;
    return digits.startsWith("55") && local(digits.slice(2))
      ? `+${text}`
      : undefined;
  }
  if (!text.startsWith("+55")) return text;
  return local(digits.slice(2)) ? text : undefined;
}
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

/** The page the file gives for what a driver told. */
const ASKED_ON_PAGE = "https://cotiju.app/";

/**
 * Why a driver's "Where they go" is left out, or "" when it is empty or can
 * be used. Its text is never repeated: the wrong column can hold a number.
 */
function areaProblem(area: string): string {
  if (area === "") return "";
  if (unconfirmed(area)) return uncheckedNote("Where they go");
  if (shown(area) !== area) {
    return '"Where they go" is left out: it holds a number';
  }
  // The contract says how long an area may be.
  return driverAreaSchema.safeParse(area).success
    ? ""
    : '"Where they go" is left out: it is longer than the site allows';
}

function services(
  tab: Tab,
  out: Lists,
  today: string,
): Record<string, unknown>[] {
  const taken = new Map<string, number>();
  return ready(tab, "Driver's name", out).flatMap((row) => {
    const { get, name, number, left, note } = row;
    // A name that holds a number may be a phone number in the wrong column.
    if (shown(name) !== name) {
      return left("their name holds a number, so the driver stays out");
    }
    if (unconfirmed(name)) {
      return left(uncheckedCell("Driver's name", "their", "driver"));
    }
    const slug = slugify(name);
    const first = taken.get(slug);
    if (slug === "") {
      return left("their name has no letter or digit, so it has no slug");
    }
    if (first !== undefined) {
      return left(`their slug is the same as row ${first}'s, which is kept`);
    }
    // A driver who hasn't said yes is never in the guide, Ready or not.
    if (get("Said yes").trim() !== "1") {
      return left('"Said yes" isn\'t ticked, so the driver stays out');
    }
    const askedOn = date(get("Asked on"));
    if (!askedOn) return left('"Asked on" isn\'t a date');
    if (askedOn > today) {
      return left(afterToday("Asked on", askedOn, today));
    }
    const vehicle = get("Vehicle").trim().toLowerCase();
    if (vehicle !== "moto" && vehicle !== "motorrete") {
      return left(`their Vehicle "${shown(vehicle)}" isn't moto or motorrete`);
    }
    // What is said about a driver never holds their number, so a number that
    // can't be read is only named.
    const line = phone(get("Phone").trim());
    if (!line || !servicePhoneSchema.safeParse(line).success) {
      return left(
        "their Phone can't be read. Write the number with its area code",
      );
    }
    taken.set(slug, number);

    // None of a driver's text is repeated here: the wrong column can hold a number.
    const whatsapp = get("WhatsApp").trim();
    if (whatsapp !== "" && whatsapp !== "0" && whatsapp !== "1") {
      note(
        "\"WhatsApp\" isn't a tick, so the file says the number isn't on WhatsApp",
      );
    }
    const work = get("Days and hours").trim();
    const working = work !== "" && !unconfirmed(work) ? hours(work) : undefined;
    if (unconfirmed(work)) {
      note(uncheckedNote("Days and hours"));
    } else if (work !== "" && !working) {
      note(
        '"Days and hours" is left out: it can\'t be read. Write it like "Seg a sáb, 7h às 18h30"',
      );
    }
    const area = get("Where they go").trim();
    const areaWhy = areaProblem(area);
    if (areaWhy) note(areaWhy);
    const cost = get("Starting price").trim();
    const from =
      cost !== "" && !unconfirmed(cost, "Starting price")
        ? price(cost)
        : undefined;
    // The contract says how much a starting price may be.
    const allowed =
      from !== undefined && driverPriceSchema.safeParse(from).success;
    if (unconfirmed(cost, "Starting price")) {
      note(uncheckedNote("Starting price"));
    } else if (cost !== "" && from === undefined) {
      note(
        '"Starting price" is left out: it can\'t be read. Write it like "R$ 15" or "A partir de R$ 12,50"',
      );
    } else if (from !== undefined && !allowed) {
      note('"Starting price" is left out: it is more than the site allows');
    } else if (allowed && (cost.match(/\d[\d.,]*/g) ?? []).length > 1) {
      // The site shows one amount: the lowest of those after "R$".
      note(`"Starting price" is read as ${inReais(from)}`);
    }
    const howToPay = get("How to pay").trim();
    const denied = DENIES.test(plain(howToPay));
    const paid =
      denied || unconfirmed(howToPay, "How to pay") ? [] : payments(howToPay);
    if (unconfirmed(howToPay, "How to pay")) {
      note(uncheckedNote("How to pay"));
    } else if (howToPay !== "" && paid.length === 0) {
      note(
        denied
          ? '"How to pay" says what there isn\'t, so it has no payments. Write only what there is'
          : '"How to pay" names none of dinheiro, pix or cartão, so it has no payments',
      );
    } else if (paid.length > 0) {
      note(readAs("How to pay", paid));
    }
    return [
      {
        slug,
        name,
        vehicle,
        phone: line,
        whatsapp: whatsapp === "1",
        consent: {
          consentedAt: askedOn,
          recordedBy: "Equipe do guia",
          scope: "nome e telefone no cotiju.app",
        },
        ...(working ? { hours: working } : {}),
        ...(area !== "" && !areaWhy ? { area } : {}),
        ...(allowed ? { priceFrom: from } : {}),
        payments: paid,
        source: "Informado pelo condutor",
        sourceUrl: ASKED_ON_PAGE,
        checkedAt: askedOn,
        license: "Direitos reservados",
      },
    ];
  });
}

const PHOTO_HEADINGS = [
  "Place",
  "Status",
  "No recognizable person",
  "Permission on",
];
const BY_HAND =
  "photos aren't loaded by this command yet: add it to the file by hand (docs/runbooks/launch.md)";

/**
 * No photo is loaded yet. Each Ready one says so when a visitor could see it,
 * and says what keeps it out otherwise. A photo shows no recognizable person,
 * has the day its author agreed in writing, and names a place in the content.
 */
function photoRows(
  tab: Tab,
  places: string[],
  lists: Lists,
  today: string,
): void {
  for (const { get, name, left: out } of ready(tab, "Place", lists)) {
    const permissionOn = date(get("Permission on"));
    if (get("No recognizable person").trim() !== "1") {
      out('"No recognizable person" isn\'t ticked, so the photo stays out');
    } else if (!permissionOn) {
      out('"Permission on" isn\'t a date, so the photo stays out');
    } else if (permissionOn > today) {
      out(
        `${afterToday("Permission on", permissionOn, today)}, so the photo stays out`,
      );
    } else if (!places.includes(name)) {
      out("no place in the file has this name");
    } else {
      out(BY_HAND);
    }
  }
}
/**
 * The spreadsheet as the content file, with what was left out and what to
 * look at. `today` is the day it is read, in Belém.
 */
export function contentFromSheet(
  workbook: Workbook,
  today = todayInBelem(),
): FromSheet {
  const start = workbook.get("Start");
  if (!start) throw new Error("the spreadsheet has no Start tab");
  // The Start tab has no heading row: each label sits in column A, its value in B.
  const rows = [...start].sort(([one], [other]) => one - other);
  const says = (text: string, after = 0) =>
    rows.find(
      ([number, cells]) => number > after && key(cells.A ?? "") === text,
    );
  const who = says("name, a role or organization");
  const email = who && says("email", who[0]);
  if (!who || !email) {
    throw new Error(
      'the Start tab has no "Name, a role or organization" row in column A, with an "Email" row under it',
    );
  }
  // An error in one of these cells counts as empty.
  const value = (row: number) => {
    const text = (start.get(row)?.B ?? "").trim();
    return ERRORS.includes(text) ? "" : text;
  };
  const name = value(who[0]);
  const address = value(email[0]);

  const placeOut: Lists = { left: [], notes: [] };
  const boatOut: Lists = { left: [], notes: [] };
  const serviceOut: Lists = { left: [], notes: [] };
  const photoOut: Lists = { left: [], notes: [] };
  const names = new Set<string>();
  const placeList = places(
    tab(workbook, "Places", PLACE_HEADINGS),
    placeOut,
    names,
    today,
  );
  const boatList = boats(tab(workbook, "Boats", BOAT_HEADINGS), boatOut, today);
  const serviceList = services(
    tab(workbook, "Moto-taxi", SERVICE_HEADINGS),
    serviceOut,
    today,
  );
  photoRows(
    tab(workbook, "Photos", PHOTO_HEADINGS),
    [...names],
    photoOut,
    today,
  );

  return {
    content: {
      destination: "cotijuba",
      ...(name && address ? { contact: { name, email: address } } : {}),
      places: placeList,
      boats: boatList,
      services: serviceList,
    },
    left: [
      ...lines(placeOut),
      ...lines(boatOut),
      ...lines(serviceOut),
      ...lines(photoOut),
    ],
    notes: [...placeOut.notes, ...boatOut.notes, ...serviceOut.notes],
  };
}
