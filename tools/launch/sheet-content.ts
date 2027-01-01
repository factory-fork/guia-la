// The owner's spreadsheet as the content file: its tabs become the places,
// the boats and the moto-taxi drivers. A Ready row with something this can't
// read is left out and named; nothing is guessed.
import {
  CATEGORY_IDS,
  isBlank,
  MAX_PLACE_PHOTOS,
  PLACE_OFFERS,
  WEEKDAYS,
} from "../../packages/core/src/index.ts";
import type { PlaceOffer, Weekday } from "../../packages/core/src/index.ts";
import {
  boatDetailsSchema,
  faresSchema,
} from "../../packages/contracts/src/boat-details.ts";
import { checkedPlaceSchema } from "../../packages/contracts/src/checked-content.ts";
import {
  driverAreaSchema,
  driverPriceSchema,
  servicePhoneSchema,
} from "../../packages/contracts/src/local-service.ts";
import { imageSize, isWholeImage, photoProblem } from "./site-content.ts";
import type { Kind, Workbook } from "./xlsx.ts";

export interface FromSheet {
  content: unknown;
  /** The rows that aren't in the content, each with its reason. */
  left: string[];
  /** What is in the content but needs a look. */
  notes: string[];
  /**
   * Each photo the content names, to write into the folder `photos` beside
   * the content file: the bytes that were checked, and the name it takes there.
   */
  copies: { file: string; bytes: Buffer }[];
}

/**
 * What the reader of the photos folder gives for a file that is there but
 * can't be opened, such as one this computer's user may not read.
 */
export const UNREADABLE = "unreadable";

/**
 * The folder `photos` beside the content file, as the owner's command reads
 * it: the bytes of the photo with this file name, undefined when nothing has
 * that name, null when what has it isn't a file, such as a link, and
 * UNREADABLE when the file is there but can't be opened. The spreadsheet
 * alone names what is read; nothing else is looked at.
 */
export type PhotoReader = (
  name: string,
) => Buffer | typeof UNREADABLE | null | undefined;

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

/**
 * YYYY-MM-DD, or the serial number of a date cell (45292 is 2024-01-01), as
 * YYYY-MM-DD. Typed digits are no date: only a number cell has a serial.
 */
function date(text: string, kind: Kind | undefined): string | undefined {
  const value = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return realDate(value) ? value : undefined;
  }
  if (kind !== "number" || !/^\d+(\.\d+)?$/.test(value)) return undefined;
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

const pad = (number: number) => String(number).padStart(2, "0");

/** A time of day as a sheet stores it in a number cell, a part of a day: 0.2916666666666667 is 07:00. */
function partOfDay(text: string): string | undefined {
  // A number cell writes midnight as 0.
  if (!/^(?:0|0?\.\d+)$/.test(text)) return undefined;
  const exact = Number(text) * 24 * 60;
  const minutes = Math.round(exact);
  // Only a float's error is rounded away, and a whole day is no time of day.
  return Math.abs(exact - minutes) < 1e-6 && minutes < 24 * 60
    ? `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
    : undefined;
}

/** "7:00" as "07:00". */
function time(text: string): string | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return undefined;
  if (Number(group(match, 1)) > 23 || Number(group(match, 2)) > 59) {
    return undefined;
  }
  return `${pad(Number(group(match, 1)))}:${group(match, 2)}`;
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
  /** The headings of row 1 that this command doesn't know and a Ready row fills. */
  unknown: string[];
  /** The letters of the columns that say nothing in row 1 and a Ready row fills. */
  untitled: string[];
  /** The headings this command has always read that row 1 says more than once. */
  repeated: string[];
  /** The letter of the column whose row 1 says this. */
  column(heading: string): string;
  /** What the cell was; undefined when the sheet doesn't say. */
  kind(number: number, heading: string): Kind | undefined;
  /** The rows from 2 on. Rows 2 and 3 hold the hint and the example; the data starts at 4. */
  rows: [number, Record<string, string>][];
}

/**
 * A tab whose columns are found by the text of their heading, not by their
 * letter. Each heading of `headings` must be there. The owner adds the ones
 * in `later` when they're needed: a tab without them works as before, and a
 * cell of one that is there is read like any other.
 */
function tab(
  workbook: Workbook,
  name: string,
  headings: string[],
  later: string[] = [],
): Tab {
  const sheet = workbook.get(name);
  if (!sheet) throw new Error(`the spreadsheet has no ${name} tab`);
  const titles = Object.entries(sheet.get(1) ?? {});
  const columns = new Map(titles.map(([letter, text]) => [key(text), letter]));
  // Of two columns with one heading, only the last is read. The old headings
  // keep that, with a note; a heading added later stops the command. Notes is
  // never read, so it may be there twice.
  const twice = (heading: string) =>
    titles.filter(([, text]) => key(text) === key(heading)).length > 1;
  const stops = later.find(twice);
  if (stops !== undefined) {
    throw new Error(`the ${name} tab has two columns headed "${stops}"`);
  }
  const repeated = headings.filter(
    (heading) => heading !== "Notes" && twice(heading),
  );
  for (const heading of headings) {
    if (!columns.has(key(heading))) {
      throw new Error(`the ${name} tab has no column headed "${heading}"`);
    }
  }
  const rows = [...sheet].filter(([number]) => number >= 2);
  // Notes is on the tabs on purpose, and never read.
  const known = [...headings, ...later, "Notes"].map(key);
  const filled = rows.filter(
    ([number, row]) =>
      number >= 4 && row[columns.get(key("Status")) ?? ""] === "Ready",
  );
  const unknown = Object.entries(sheet.get(1) ?? {})
    .filter(
      ([letter, text]) =>
        text.trim() !== "" &&
        !known.includes(key(text)) &&
        filled.some(([, row]) => (row[letter] ?? "").trim() !== ""),
    )
    .map(([, text]) => text.trim());
  // A column that says nothing in row 1 is never read, and nothing else says
  // it's there. The columns are named from left to right: A comes before AA.
  const titled = new Set(
    titles.filter(([, text]) => text.trim() !== "").map(([letter]) => letter),
  );
  const untitled = [
    ...new Set(
      filled.flatMap(([, row]) =>
        Object.keys(row).filter(
          (letter) => (row[letter] ?? "").trim() !== "" && !titled.has(letter),
        ),
      ),
    ),
  ].sort((one, other) => one.length - other.length || (one < other ? -1 : 1));
  return {
    name,
    unknown,
    untitled,
    repeated,
    // Of a column added later, this command reads what is there: an error in
    // it keeps its row out, like in any other column it reads.
    headings: [
      ...headings,
      ...later.filter((heading) => columns.has(key(heading))),
    ],
    column: (heading) => columns.get(key(heading)) ?? "",
    kind: (number, heading) =>
      sheet.kinds?.get(`${columns.get(key(heading))}${number}`),
    rows,
  };
}

interface Lists {
  /** Why each row is left out, with its row's number so the lines can follow the rows. */
  left: [number, string][];
  notes: string[];
}

/**
 * What says that a column is filled and not read: one with a heading this
 * command doesn't know, such as a mistyped one, or with no heading at all.
 */
const unknownNotes = ({ name, unknown, untitled, repeated }: Tab) => [
  ...repeated.map(
    (heading) =>
      `${name}: more than one column is headed "${heading}", so only the last one is read. Keep one of them`,
  ),
  ...unknown.map(
    (heading) =>
      `${name}: the column headed "${shown(heading)}" isn't one this command reads, so nothing in it is used. Check the heading`,
  ),
  ...untitled.map(
    (letter) =>
      `${name}: the column ${letter} has no heading in row 1, so nothing in it is used. Write its heading there`,
  ),
];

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

/** A text as it is searched for numbers: full-width digits and marks count as the plain ones. */
const asWritten = (text: string) => text.normalize("NFKC");

/** Text the owner is shown again, unless it may hold someone's phone number. */
const shown = (text: string) =>
  asWritten(text).replace(/\D/g, "").length < 6 ? text : "a number";

interface Ready {
  /** The row's number in the spreadsheet, and the name that names it. */
  number: number;
  name: string;
  /** The text of the cell under this heading; "" when the cell is empty. */
  get(heading: string): string;
  kind(heading: string): Kind | undefined;
  /** The day the cell under this heading holds, as YYYY-MM-DD. */
  day(heading: string): string | undefined;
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
    // A formula saved without its result gives no text, and it isn't an empty
    // cell: an Exceptions one read as empty would have the boat sail.
    const unsaved =
      status === "Ready"
        ? tab.headings.find(
            (heading) =>
              heading !== "Notes" && tab.kind(number, heading) === "unsaved",
          )
        : undefined;
    if (unsaved !== undefined) {
      const who = name === "" ? "" : `, ${shown(name)}`;
      out.left.push([
        number,
        `${tab.name} row ${number}${who}: its "${unsaved}" cell holds a formula without a result: open the spreadsheet, save it again, or write the value`,
      ]);
      continue;
    }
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
      kind: (heading) => tab.kind(number, heading),
      day: (heading) =>
        date(row[tab.column(heading)] ?? "", tab.kind(number, heading)),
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

/** The note that says a cell holds only what visitors can't see. */
const blankNote = (heading: string) =>
  `"${heading}" is left out: it holds only characters that show nothing`;

/** Adds that note for each of these cells that holds a number, and one for a link to WhatsApp or Telegram. */
function noteNumbers({ get, note }: Ready, headings: string[]): void {
  for (const heading of headings) {
    if (shown(get(heading)) !== get(heading)) note(numberNote(heading));
  }
  // Other links may hold long numbers, such as a map's, that are nobody's.
  const link = get("Page or map link").trim();
  if (!isChatLink(link)) return;
  // A channel's link, say, shows no number, so none is claimed.
  note(
    shown(link) !== link
      ? numberNote("Page or map link")
      : `"Page or map link" opens WhatsApp or Telegram, which may show someone's number, so check that its owner agreed`,
  );
}

/** The hosts that open a chat on WhatsApp or Telegram. */
const CHAT_HOSTS = "(?:wa\\.me|wa\\.link|whatsapp\\.com|t\\.me|telegram\\.me)";
/** One of those hosts, or a subdomain of one. */
const CHAT_HOST = new RegExp(`(?:^|\\.)${CHAT_HOSTS}\\.?$`);
/** The two schemes that open those apps. */
const CHAT_SCHEME = "(?:tg|whatsapp):";

/** Whether a link leads to WhatsApp or Telegram, by its scheme or its host. */
function isChatLink(text: string): boolean {
  if (new RegExp(`^${CHAT_SCHEME}`, "i").test(text)) return true;
  if (!/^https?:/i.test(text) || !URL.canParse(text)) return false;
  return CHAT_HOST.test(new URL(text).hostname);
}

/**
 * A link with a user name or a password before its host, as
 * https://a:b@example.org has, with any number of slashes or backslashes; an
 * http or https link needs none. An "@" after the host, in a path, holds
 * neither.
 */
const LOGIN = /(?:https?:[/\\]*|[a-z][\w+.-]*:[/\\]+)[^\s/\\?#]+@/i;

/** Whether the one link of a cell holds such a login, spaces and all. */
const holdsLogin = (text: string) => LOGIN.test(text.replace(/\s/g, ""));

/** Why a place or a boat with such a link stays out. The link isn't repeated. */
const LINK_WITH_LOGIN =
  'its "Page or map link" holds a user name or a password. Write the link without them';

/** What a link's parameter, or a part of its name, is called when it carries a phone number. */
const PHONE_NAMES = new Set([
  "phone",
  "tel",
  "telefone",
  "fone",
  "celular",
  "cel",
  "mobile",
  "whatsapp",
  "zap",
]);

/**
 * Whether a parameter's name says phone. Its parts are set apart by "_", "-"
 * or digits, and also where a capital follows a small letter; "WhatsApp" is
 * one word with a capital inside, so the name is split both ways.
 */
const saysPhone = (name: string) =>
  [/[_\-\d]+/, /[_\-\d]+|(?<=[a-z])(?=[A-Z])/].some((apart) =>
    name.split(apart).some((part) => PHONE_NAMES.has(part.toLowerCase())),
  );

/** Whether a link's query or fragment has a parameter named for a phone. */
const namesPhone = (link: string) =>
  link
    .slice(link.search(/[?#]|$/))
    .split(/[?#&;]/)
    .some(
      (part) =>
        part.includes("=") &&
        [...new URLSearchParams(part).keys()].some(saysPhone),
    );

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
  "menos",
  "nao",
  "nem",
  "nenhum",
  "nenhuma",
  "nunca",
  "falta",
  "exceto",
  "fora do ar",
  "em breve",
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

/** A place of the content as this command writes it, while its photos are added. */
type Place = Record<string, unknown> & {
  slug: string;
  photos?: Record<string, unknown>[];
};

/** A chat host anywhere in a text, with or without "https://", or a chat scheme. */
const CHAT_IN_TEXT = new RegExp(
  `(?<![\\p{L}\\p{N}-])(?:${CHAT_HOSTS}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])|${CHAT_SCHEME}(?=\\S))`,
  "iu",
);

/** The private link a free text holds, said without repeating it, and what to do. */
function privateLink(text: string): { what: string; fix: string } | undefined {
  if (CHAT_IN_TEXT.test(text)) {
    return {
      what: "a link to WhatsApp or Telegram",
      fix: "Write it without the link",
    };
  }
  return LOGIN.test(text)
    ? {
        what: "a link with a user name or a password",
        fix: "Write the link without them",
      }
    : undefined;
}

/** A day written in digits with its four-digit year, day first or year first. */
const WRITTEN_DATE =
  /(?<!\d)(?:((?:19|20)\d{2})-(\d{2})-(\d{2})|(\d{1,2})([-./])(\d{1,2})\5((?:19|20)\d{2}))(?!\d)/g;
/** A time of day: 08:00, 8h30, 08.00 or 17h. */
const CLOCK = "(?:[01]?\\d|2[0-3])(?:[:h.][0-5]\\d|h)";
/** What may stand between two clock times, or join one to another number. */
const JOINER = "(?:[^\\S\\n]|[-–—./:()])";
/** What may stand between two times of a range or a list of them. */
const BETWEEN = "(?:[^\\S\\n]|[-–—./:,;])";
/**
 * Whole times, ranges and lists of them. One that other digits stand next to,
 * on the same line, may be a piece of a phone number, so it is not set aside.
 */
const CLOCK_TIME = new RegExp(
  `(?<!\\d|\\d${JOINER}{1,5})${CLOCK}(?:${BETWEEN}{1,5}${CLOCK})*(?!${JOINER}{0,5}\\d)`,
  "gi",
);
/** An amount after "R$": no more digits than a price has. */
const PRICE = /R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d{1,4})(?:,\d{1,2})?(?!\d)/gi;
/** Eight digits or more, with only a few characters between two, none a letter; a line break is one of them. */
const PHONE_IN_TEXT = /\d(?:[^\p{L}\d]{0,5}\d){7,}/u;

/**
 * Whether a text holds what could be a phone number. Only what is surely
 * something else is taken out first, and a letter keeps its place, so the
 * digits on its two sides don't join.
 */
function holdsPhone(text: string): boolean {
  const rest = asWritten(text)
    .replace(WRITTEN_DATE, (all, year, month, day, first, _, second, last) =>
      dayIn(Number(year ?? last), Number(month ?? second), Number(day ?? first))
        ? "x"
        : all,
    )
    .replace(PRICE, "x")
    .replace(CLOCK_TIME, "x");
  return PHONE_IN_TEXT.test(rest);
}

/**
 * What a cell such as "How to get there" or "Tips" says, as visitors read
 * it; undefined when the cell is empty, says nothing that shows, isn't
 * checked yet or holds a private link, or, in "Tips", a phone number. Other
 * numbers are used: the note says so.
 */
function prose({ get, note }: Ready, heading: string): string | undefined {
  const text = get(heading).trim();
  // trim() keeps a zero-width space, and a launch refuses it as blank.
  if (isBlank(text)) {
    if (text !== "") note(blankNote(heading));
    return undefined;
  }
  const secret = privateLink(text);
  if (secret) {
    note(`"${heading}" is left out: it holds ${secret.what}. ${secret.fix}`);
    return undefined;
  }
  if (heading === "Tips" && holdsPhone(text)) {
    note(
      '"Tips" is left out: it holds what looks like a phone number. Write it without the number',
    );
    return undefined;
  }
  const waiting = unconfirmed(text) || saysNothing(text);
  if (waiting) note(uncheckedNote(heading));
  else if (shown(text) !== text) note(numberNote(heading));
  return waiting ? undefined : text;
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

function places(
  tab: Tab,
  out: Lists,
  /** Each place kept, by its name: the Photos tab names a place by it. */
  kept: Map<string, Place>,
  today: string,
): Place[] {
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
    if (!checkedPlaceSchema.shape.slug.safeParse(slug).success) {
      return left("its name is too long for the site. Use a shorter one");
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
    const checkedAt = row.day("Checked on");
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
    if (holdsLogin(link)) return left(LINK_WITH_LOGIN);
    if (!isWebLink(link)) {
      return left(
        link === ""
          ? '"Page or map link" is empty'
          : `its "Page or map link" "${shown(link)}" isn't an http or https link`,
      );
    }
    taken.set(slug, number);

    // What visitors read is used even when it holds a number: the note says so.
    noteNumbers(row, ["Name", "Description"]);
    const how = prose(row, "How to get there");
    const tips = prose(row, "Tips");
    const there = get("What's there").trim();
    const denied = DENIES.test(plain(there)) || CLOSED.test(plain(there));
    const offered =
      there !== "" && !unconfirmed(there, "What's there") && !denied
        ? offers(there)
        : [];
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
    const place: Place = {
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
      ...(how !== undefined ? { howToGetThere: { "pt-BR": how } } : {}),
      ...(tips !== undefined ? { tips: { "pt-BR": tips } } : {}),
      source: who,
      sourceUrl: link,
      checkedAt,
      license: licence(link),
    };
    kept.set(name, place);
    return [place];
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

/** What keeps a written day from being one day of the calendar. */
type NoDay =
  { why: "calendar" } | { why: "outside" } | { why: "two years"; last: string };

/**
 * The one day an entry means by "25 Dec" or "25 Dec 2026", as `match` holds
 * it (the day, the month and, when it's written, the year) and `month` names
 * it. A day without its year takes the one year that falls from `from` to
 * `until`; when two fall there, `last` is the later year.
 */
function dayOf(
  match: RegExpMatchArray,
  month: number,
  from: string,
  until: string,
): { date: string } | NoDay {
  const day = Number(group(match, 1));
  const year = group(match, 3);
  // With its year written, a day is one day of the calendar, inside the dates or not.
  if (year !== "") {
    const date = dayIn(Number(year), month, day);
    if (!date) return { why: "calendar" };
    return from <= date && date <= until ? { date } : { why: "outside" };
  }
  const inside: string[] = [];
  for (
    let at = Number(from.slice(0, 4));
    at <= Number(until.slice(0, 4));
    at++
  ) {
    const candidate = dayIn(at, month, day);
    if (candidate !== undefined && candidate >= from && candidate <= until) {
      inside.push(candidate);
    }
  }
  if (inside.length === 0) return { why: "outside" };
  const [only, ...others] = inside;
  if (others.length > 0) {
    return { why: "two years", last: others.at(-1)?.slice(0, 4) ?? "" };
  }
  return only ? { date: only } : { why: "outside" };
}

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
    // The day and month as written, for when the owner has to add the year.
    const dayAndMonth = written.replace(
      /^(\d{1,2}\s+[^\s:]+)(?:\s+\d{4})?\s*:[\s\S]*$/,
      "$1",
    );
    const day = dayOf(match, month, from, until);
    if ("why" in day) {
      if (day.why === "calendar") {
        return problem(
          `its exception "${written}" isn't a day of the calendar`,
        );
      }
      if (day.why === "outside") {
        return problem(
          `its exception "${written}" is outside ${from} to ${until}`,
        );
      }
      return problem(
        `its exception "${written}" is in two years from ${from} to ${until}. Write the year, as "${dayAndMonth} ${day.last}: ${rest}"`,
      );
    }
    const { date } = day;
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

/** A day and its month as an entry of the Holidays cell writes them, with the year when it's written. */
const DAY = /^(\d{1,2}) ([a-z]+)(?: (\d{4}))?$/;

/**
 * A boat's holidays, sorted and once each: one per entry after a semicolon,
 * a comma or a line break, written "25 Dec", "25 Dec 2026", 2026-12-25, or
 * as the number of a date cell. A day without its year takes the one year
 * that falls from `from` to `until`, as an exception's does. One entry that
 * can't be read leaves them all out, and `problem` names it.
 */
function holidays(
  text: string,
  kind: Kind | undefined,
  from: string,
  until: string,
): { list: string[]; problem?: string } {
  const list: string[] = [];
  // With a day missing, no sailing could be told from a holiday.
  const problem = (why: string) => ({ list: [] as string[], problem: why });
  const entries = text
    .split(/[;,\n]/)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  for (const written of entries) {
    const match = DAY.exec(plain(written));
    const month = match ? MONTHS.get(group(match, 2)) : undefined;
    if (match && month !== undefined) {
      // It reads as a day, so it holds no phone number: it is named as written.
      const day = dayOf(match, month, from, until);
      if ("why" in day) {
        return problem(
          day.why === "calendar"
            ? `its holiday "${written}" isn't a day of the calendar`
            : day.why === "outside"
              ? `its holiday "${written}" is outside ${from} to ${until}`
              : `its holiday "${written}" is in two years from ${from} to ${until}. Write the year, as "${written} ${day.last}"`,
        );
      }
      list.push(day.date);
      continue;
    }
    // The number of a date cell is a whole day, like a day with its year.
    const cell = date(written, kind);
    if (cell) {
      // A date cell of these years has five digits, so a longer one may be someone's number.
      if (cell < from || cell > until) {
        return problem(
          `its holiday "${shown(written)}" is outside ${from} to ${until}`,
        );
      }
      list.push(cell);
      continue;
    }
    return problem(
      /^\d{4}-\d{2}-\d{2}$/.test(written)
        ? `its holiday "${written}" isn't a day of the calendar`
        : `its holiday "${DATE_SHAPE.test(written) ? written : shown(written)}" can't be read. Write "25 Dec", "25 Dec 2026" or 2026-12-25`,
    );
  }
  return { list: [...new Set(list)].sort() };
}

/** The shape of a day written in digits, such as 25/12/2026: no phone number has it. */
const DATE_SHAPE =
  /^(?:(?:0?[1-9]|[12]\d|3[01])([-./])(?:0?[1-9]|1[0-2])\1(?:20)?\d{2}|20\d{2}([-./])(?:0?[1-9]|1[0-2])\2(?:0?[1-9]|[12]\d|3[01]))$/;

/** A boat's four prices: the heading of each, and what the file calls it. */
const FARES = [
  ["Weekday price", "weekday"],
  ["Saturday price", "saturday"],
  ["Sunday price", "sunday"],
  ["Holiday price", "holiday"],
] as const;

/** The least a fare can be, in centavos: less is a time or a percentage, such as 0.5. */
const MIN_FARE_CENTAVOS = 100;

/** The most a fare can be, in reais: more than this is a wrong cell, such as a date's number. */
const MAX_FARE_REAIS = 500;

/** A fare in centavos as the owner reads it: "R$ 1.400,00". */
const fareInReais = (centavos: number) =>
  `R$ ${(centavos / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/**
 * One fare in centavos, as its cell writes it: "R$ 14,00", "14,00", "14" or
 * the 14.5 of a number cell. Anything else, such as a second amount, a word
 * or zero, reads as undefined: a price is never guessed. The digits are
 * counted by hand, so no cent is lost the way a float can lose one.
 */
function fare(text: string): number | undefined {
  const match = /^(?:r\$\s*)?(\d{1,7})(?:[.,](\d{1,2}))?$/i.exec(text.trim());
  if (!match) return undefined;
  const centavos =
    Number(group(match, 1)) * 100 + Number(group(match, 2).padEnd(2, "0"));
  return centavos > 0 ? centavos : undefined;
}

/** What a "Boat kind" cell may say, and the kind the file writes: a normal boat is a regular one, and a rápida a fast one. */
const KINDS = [
  ["regular", "regular"],
  ["normal", "regular"],
  ["fast", "fast"],
  ["rapido", "fast"],
  ["rapida", "fast"],
] as const;
const boatKind = (text: string): "regular" | "fast" | undefined =>
  KINDS.find(([word]) => word === plain(text.trim()))?.[1];

/** The longest crossing, in minutes: more than this is a wrong cell, such as a date's number. */
const MAX_CROSSING_MINUTES = 300;

/** A crossing time in whole minutes, as the site takes it; undefined for anything else. */
function crossing(text: string): number | undefined {
  const minutes = /^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined;
  // The contract says how many minutes the site takes.
  return minutes !== undefined &&
    boatDetailsSchema.shape.crossingMinutes.safeParse(minutes).success
    ? minutes
    : undefined;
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

/** What a boat's row may add later, in the order the runbook lists them. */
const LATER_BOAT_HEADINGS = [
  ...FARES.map(([heading]) => heading),
  "Holidays",
  "All holidays listed",
  "Boat kind",
  "Crossing minutes",
  "How to pay",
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
    // Typed text such as "0.30" is no part of a day.
    const numeric = row.kind("Departure times") === "number";
    const parts = numeric
      ? written.map((part) => partOfDay(part))
      : ([] as undefined[]);
    const times = written
      .map((part, n) => parts[n] ?? time(part))
      .filter((moment): moment is string => moment !== undefined);
    if (times.length === 0 || times.length !== written.length) {
      return left(
        '"Departure times" isn\'t a list of times such as 7:00, 11:30',
      );
    }
    const validFrom = row.day("Valid from");
    const validUntil = row.day("Valid until");
    const checkedAt = row.day("Checked on");
    if (!validFrom || !validUntil || !checkedAt) {
      const bad = ["Valid from", "Valid until", "Checked on"].filter(
        (heading) => !row.day(heading),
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
    if (holdsLogin(link)) return left(LINK_WITH_LOGIN);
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
    // The owner sees a clock time in the cell, so the note says which was read.
    const fromNumber = parts.filter((moment) => moment !== undefined);
    if (fromNumber.length > 0) {
      note(`"Departure times" is read as ${fromNumber.join(", ")}`);
    }
    for (const { exception, written } of list) {
      if (addsToUsual(exception, list, days)) {
        note(
          `its exception "${written}" adds to the usual times, which still run that day. To replace them, write "25 Dec: no boats; 25 Dec: 08:00, 10:00"`,
        );
      }
    }
    if (link === "")
      note(`its page or map link is empty, so the file says ${NO_PAGE}`);
    const more = extras(row, { who, checkedAt, validFrom, validUntil });
    return [
      {
        slug,
        from: name,
        to,
        operator,
        days,
        departures: [...new Set(times)].sort(),
        exceptions: list.map(({ exception }) => exception),
        ...more,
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

/**
 * What the owner adds to a boat's row later: its kind, its crossing time,
 * how to pay, and its prices with the holidays they need. What can't be read
 * is left out with a note: the boat stays.
 */
function extras(
  row: Ready,
  boat: {
    who: string;
    checkedAt: string;
    validFrom: string;
    validUntil: string;
  },
): Record<string, unknown> {
  const { get, note } = row;
  const { who, checkedAt, validFrom, validUntil } = boat;
  const details: Record<string, unknown> = {};

  const written = get("Boat kind").trim();
  const kind = unconfirmed(written) ? undefined : boatKind(written);
  if (unconfirmed(written)) note(uncheckedNote("Boat kind"));
  else if (written !== "" && !kind) {
    note(`"Boat kind" is left out: "${shown(written)}" isn't regular or fast`);
  }
  if (kind) details.kind = kind;

  const ticked = row.kind("Crossing minutes") === "boolean";
  const minutes = ticked ? undefined : crossing(get("Crossing minutes"));
  if (ticked) {
    note(
      '"Crossing minutes" is left out: it is a tick box, not a number of minutes. Write it like 45',
    );
  } else if (get("Crossing minutes").trim() !== "" && minutes === undefined) {
    note(
      '"Crossing minutes" is left out: it isn\'t a whole number of minutes above zero. Write it like 45',
    );
  } else if (minutes !== undefined && minutes > MAX_CROSSING_MINUTES) {
    // The cell may hold someone's number, so it isn't repeated.
    note(
      `"Crossing minutes" is left out: it is more than ${MAX_CROSSING_MINUTES} minutes, the longest crossing this command takes. Write it in minutes, like 45`,
    );
  } else if (minutes !== undefined) {
    details.crossingMinutes = minutes;
    note(
      `"Crossing minutes" is read as ${minutes} ${minutes === 1 ? "minute" : "minutes"}`,
    );
  }

  const paid = paidWith(row);
  if (paid.length > 0) details.payments = paid;

  const listed = get("All holidays listed").trim();
  if (listed !== "" && listed !== "0" && listed !== "1") {
    note(
      `"All holidays listed" says "${shown(listed)}": tick it with 1 or leave it empty`,
    );
  }
  // Only the prices that are filled in go in: the site shows no price that isn't.
  const rates: Record<string, number> = {};
  const read: string[] = [];
  for (const [heading, name] of FARES) {
    const price = get(heading).trim();
    // A ticked box reads as "1", which is no amount.
    if (row.kind(heading) === "boolean") {
      note(
        `"${heading}" is left out: it is a tick box, not an amount. Write it like "R$ 14,00", "14,00" or 14.5`,
      );
      continue;
    }
    const amount = unconfirmed(price) ? undefined : fare(price);
    if (unconfirmed(price)) note(uncheckedNote(heading));
    else if (price !== "" && amount === undefined) {
      note(
        `"${heading}" is left out: it isn't one amount above zero. Write it like "R$ 14,00", "14,00" or 14.5`,
      );
    } else if (amount !== undefined && amount < MIN_FARE_CENTAVOS) {
      note(
        `"${heading}" is left out: it is under ${fareInReais(MIN_FARE_CENTAVOS)}, which no fare is. A time or percentage cell holds such a number. Write it like "R$ 14,00", "14,00" or 14.5`,
      );
    } else if (amount !== undefined && amount > MAX_FARE_REAIS * 100) {
      // Six digits or more may be someone's number, so those aren't repeated.
      const reais = String(Math.floor(amount / 100));
      const said = shown(reais) === reais ? fareInReais(amount) : shown(reais);
      note(
        `"${heading}" is left out: ${said} is more than ${fareInReais(MAX_FARE_REAIS * 100)}, the most a fare can be`,
      );
    } else if (amount !== undefined) {
      rates[name] = amount;
      read.push(`"${heading}" is read as ${fareInReais(amount)}`);
    }
  }
  const priced = Object.keys(rates).length > 0;
  // With no price in the file, what is said of the holidays has nothing to do.
  const unused = () => {
    if (get("Holidays").trim() !== "" || listed === "1") {
      note(
        '"Holidays" and "All holidays listed" aren\'t used, because the file has no price for this boat',
      );
    }
  };
  if (!priced) unused();
  if (priced) {
    // The contract refuses a fare that runs out before the day it was checked.
    if (validUntil < checkedAt) {
      note(
        `its prices are left out: its Valid until (${validUntil}) is before its Checked on (${checkedAt})`,
      );
      unused();
      return details;
    }
    const fares: Record<string, unknown> = {
      rates,
      source: who,
      checkedAt,
      validUntil,
    };
    const { list, problem } = holidays(
      get("Holidays"),
      row.kind("Holidays"),
      validFrom,
      validUntil,
    );
    // A price can be wrong and still read, so the owner sees how each was taken.
    note(read.join("; "));
    if (problem) note(problem);
    else if (list.length > 0) {
      fares.holidayDates = list;
      // The tick says every holiday is listed, which is what lets the site price the other days.
      if (listed === "1")
        fares.holidayCoverage = { from: validFrom, until: validUntil };
    }
    // Nor does a tick over an empty cell count: the site prices no sailing until a holiday is listed.
    if (!fares.holidayCoverage) {
      note(
        'the site shows its price list, but the sailings on days not in "Holidays" show no price of their own until every holiday is listed and "All holidays listed" is ticked',
      );
    }
    // The contract has the last word on what a launch takes.
    if (faresSchema.safeParse(fares).success) details.fares = fares;
    else {
      note(
        "its prices are left out: the site can't take them as they're written",
      );
      unused();
    }
  }
  return details;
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
  [["dinheiro"], "cash"],
  [["pix"], "pix"],
  [["cartao", "cartoes"], "card"],
] as const;
const PAYMENT_WORDS = PAYMENTS.map(
  ([words, payment]) => [wholeWord([...words]), payment] as const,
);

/** What a "How to pay" text names, in the file's order. */
function payments(text: string): string[] {
  const said = plain(text);
  return PAYMENT_WORDS.filter(([word]) => word.test(said)).map(
    ([, payment]) => payment,
  );
}

/**
 * What the "How to pay" of a driver or of a boat names, with the note that
 * says how it was read, or why it has no payments. Both are read the same.
 */
function paidWith({ get, note }: Ready): string[] {
  const howToPay = get("How to pay").trim();
  const denied = DENIES.test(plain(howToPay)) || CLOSED.test(plain(howToPay));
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
  return paid;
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
    const askedOn = row.day("Asked on");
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
    const paid = paidWith(row);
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
/** What a photo needs of its row, which the owner adds later. */
const LATER_PHOTO_HEADINGS = [
  "File name",
  "What it shows",
  "Author's credit",
  "License",
  "Page link",
];
const RESERVED = "Direitos reservados";
/** The name of a file the site shows: a JPEG, a PNG or a WebP, by how its name ends. */
const IMAGE = /^.+\.(jpe?g|png|webp)$/i;

/** What a cell visitors read may hold that says nothing, as the whole cell. Without accents, as plain() reads it. */
const SAYS_NOTHING = new Set([
  "-",
  // An en dash and an em dash.
  "–",
  "—",
  "n/a",
  "n/d",
  "nd",
  "todo",
  "tbd",
  "nao sei",
  "nao informado",
  "desconhecido",
  "unknown",
  "nenhum",
  "nenhuma",
  "sem licenca",
  "?",
]);

/** Whether the whole of a cell says nothing. */
const saysNothing = (text: string) =>
  SAYS_NOTHING.has(plain(text).replace(/\s+/g, " ").trim());

/**
 * Why a photo's "What it shows", "Author's credit" or "License" can't be
 * shown, or "" when it can. Visitors read all three, so each keeps the rules of
 * "Who confirmed it", and a "?" in one says it isn't checked.
 */
function textProblem(heading: string, text: string): string {
  if (isBlank(text)) return `"${heading}" is empty, so the photo stays out`;
  const secret = privateLink(text);
  if (secret) {
    return `"${heading}" holds ${secret.what}, so the photo stays out. ${secret.fix}`;
  }
  if (saysNothing(text) || unconfirmed(text) || text.includes("?")) {
    return uncheckedCell(heading, "its", "photo");
  }
  return shown(text) !== text
    ? `"${heading}" holds a number, so the photo stays out`
    : "";
}

/** After this many names in a row that can't be opened, the folder itself can't be read. */
const MAX_UNREADABLE_NAMES = 100;

/**
 * The name a photo takes in the folder photos: <place slug>-1.jpg, then -2,
 * and so on. A file with another content is never replaced, so a name that
 * is taken moves on to the next number. One that holds this same photo, from
 * an earlier run, stays. `taken` holds the names given in this run, whose
 * copies are made only once the whole spreadsheet is read; a name is added
 * when it's given here.
 */
function cleanName(
  slug: string,
  extension: string,
  bytes: Buffer,
  read: PhotoReader,
  taken: Set<string>,
): { file: string; copy: boolean } {
  // A folder that can't be read makes every name look taken, without end.
  let unreadable = 0;
  for (let n = 1; ; n++) {
    const file = `${slug}-${n}.${extension}`;
    const there = read(file);
    unreadable = there === UNREADABLE ? unreadable + 1 : 0;
    if (unreadable === MAX_UNREADABLE_NAMES) {
      throw new Error(
        `the folder photos can't be read: ${MAX_UNREADABLE_NAMES} names in a row couldn't be opened. Check that this computer can read the folder, and run the command again`,
      );
    }
    // A file that can't be opened may hold anything, so its name is taken.
    if (Buffer.isBuffer(there) && there.equals(bytes)) {
      return { file, copy: false };
    }
    if (there === undefined && !taken.has(file)) {
      taken.add(file);
      return { file, copy: true };
    }
  }
}

/**
 * The Ready photos a visitor could see, each loaded from the owner's file in
 * the photos folder, through `read`. The photo must be an image the site
 * shows, with no camera data, no heavier than the site takes, and with a
 * size in its first bytes. What can't be used is left out, named with how to
 * fix it. A photo shows no recognizable person, has the day its author agreed
 * in writing, and names a place in the content. `copies` gets each one that
 * still has to be copied under its clean name.
 */
function photoRows(
  tab: Tab,
  kept: Map<string, Place>,
  lists: Lists,
  today: string,
  read: PhotoReader,
  copies: FromSheet["copies"],
): void {
  // The clean names given in this run: their copies come only once the whole spreadsheet is read.
  const taken = new Set<string>();
  // The photos loaded for each place, each with its row: one place shows none twice.
  const loaded = new Map<Place, { number: number; bytes: Buffer }[]>();
  const rows = ready(tab, "Place", lists);
  // An absent column reads as empty cells, which the owner can't fill in.
  const missing = ["File name", "What it shows", "Author's credit"].filter(
    (heading) => !tab.headings.includes(heading),
  );
  if (rows.length > 0) {
    lists.notes.push(
      ...missing.map(
        (heading) =>
          `${tab.name}: the tab has no column headed "${heading}", so no photo is used. Add the column`,
      ),
    );
  }
  for (const row of rows) {
    const { get, name, number, left: out, note } = row;
    const permissionOn = row.day("Permission on");
    if (get("No recognizable person").trim() !== "1") {
      out('"No recognizable person" isn\'t ticked, so the photo stays out');
      continue;
    }
    if (!permissionOn) {
      out('"Permission on" isn\'t a date, so the photo stays out');
      continue;
    }
    if (permissionOn > today) {
      out(
        `${afterToday("Permission on", permissionOn, today)}, so the photo stays out`,
      );
      continue;
    }
    const place = kept.get(name);
    if (!place) {
      out("no place in the file has this name");
      continue;
    }
    if ((place.photos?.length ?? 0) >= MAX_PLACE_PHOTOS) {
      out(
        `this place already has ${MAX_PLACE_PHOTOS} photos, the most the site shows, so the photo stays out`,
      );
      continue;
    }
    if (missing.length > 0) {
      out("the tab lacks a column a photo needs, so the photo stays out");
      continue;
    }
    const shows = get("What it shows").trim();
    const credit = get("Author's credit").trim();
    const license = get("License").trim();
    const texts: [string, string][] = [
      ["What it shows", shows],
      ["Author's credit", credit],
    ];
    // An empty one means the rights are reserved. A filled one is never replaced by that.
    if (license !== "") texts.push(["License", license]);
    const unsaid = texts
      .map(([heading, text]) => textProblem(heading, text))
      .find((why) => why !== "");
    if (unsaid !== undefined) {
      out(unsaid);
      continue;
    }
    const fileName = get("File name").trim();
    // A phone's file names hold long numbers, which are never repeated.
    const named = (words: string) =>
      shown(fileName) === fileName ? words : 'the file its "File name" names';
    if (fileName === "") {
      out(
        'its "File name" is empty, so the photo stays out. Write there the name of the photo\'s file, which goes in the folder photos beside the content file',
      );
      continue;
    }
    // A name that could lead out of the folder is refused: nothing is read for it.
    if (/[/\\]|\.\./.test(fileName)) {
      out(
        `${named(`its "File name" "${fileName}"`)} isn't a plain file name, so the photo stays out. Write only the file's name`,
      );
      continue;
    }
    const image = IMAGE.exec(fileName);
    if (!image) {
      out(
        `${named(`its "File name" "${fileName}"`)} isn't a JPEG, PNG or WebP, so the photo stays out. Save the photo as one of those`,
      );
      continue;
    }
    // The clean name's ending is in lower case, whatever the owner wrote.
    const extension = group(image, 1).toLowerCase();
    const bytes = read(fileName);
    if (bytes === UNREADABLE) {
      out(
        `${named(`its file "${fileName}"`)} can't be opened, so the photo stays out. Check that this computer can read the file`,
      );
      continue;
    }
    if (bytes === null) {
      out(
        `${named(`"${fileName}"`)} in the folder photos is a link or a folder, not a file, so the photo stays out. Put a copy of the photo there`,
      );
      continue;
    }
    if (!bytes) {
      out(
        `${
          shown(fileName) === fileName
            ? `there's no file named "${fileName}" in`
            : 'the file its "File name" names isn\'t in'
        } the folder photos beside the content file, so the photo stays out. Put it there`,
      );
      continue;
    }
    const problem = photoProblem(fileName, bytes);
    if (problem) {
      // The site build makes the same check; these words say how to fix the file.
      const fix =
        problem.fix ||
        "save it again as that kind of image, or give the file the name of what it is";
      out(
        `${named(`its file "${fileName}"`)} ${problem.wrong}, so the photo stays out. ${fix.charAt(0).toUpperCase()}${fix.slice(1)}`,
      );
      continue;
    }
    const size = imageSize(bytes);
    if (!size) {
      out(
        `${named(`its file "${fileName}"`)} has no width and height that can be read, so the photo stays out. Save it again as a JPEG, PNG or WebP`,
      );
      continue;
    }
    if (!isWholeImage(bytes)) {
      out(
        `${named(`its file "${fileName}"`)} isn't a whole image, so the photo stays out. Copy it again from the original, or save it again`,
      );
      continue;
    }
    // By content, so the same picture under another name is the same photo too.
    // Without this, the second copy would take a number of its own on the first
    // run and the first one's on the next.
    const same = loaded.get(place)?.find((photo) => photo.bytes.equals(bytes));
    if (same) {
      out(`it is the same photo as row ${same.number}'s, so it stays out`);
      continue;
    }
    loaded.set(place, [...(loaded.get(place) ?? []), { number, bytes }]);
    const link = get("Page link").trim();
    // A link to a chat may hold someone's number, and one with a user name or
    // a password holds a secret, so neither reaches the file.
    const chat = isChatLink(link);
    const secret = holdsLogin(link);
    const phone = namesPhone(link);
    if (chat) {
      note(
        'its "Page link" opens WhatsApp or Telegram, so the photo has no link in the file',
      );
    } else if (secret) {
      // What it holds isn't repeated, in the file or here.
      note(
        'its "Page link" holds a user name or a password, so the photo has no link in the file. Write the link without them',
      );
    } else if (link !== "" && !isWebLink(link)) {
      note(
        `its "Page link" "${shown(link)}" isn't an http or https link, so the photo has no link in the file`,
      );
    } else if (phone) {
      note(
        'its "Page link" has a part named for a phone number, so the photo has no link in the file. Write the link without it',
      );
    } else if (shown(link) !== link) {
      note(`its ${numberNote("Page link")}`);
    }
    const { file, copy } = cleanName(place.slug, extension, bytes, read, taken);
    place.photos = [
      ...(place.photos ?? []),
      {
        file,
        width: size.width,
        height: size.height,
        alt: { "pt-BR": shows },
        credit,
        license: license || RESERVED,
        // A link that isn't used is left out: the photo then has none.
        ...(!chat && !secret && !phone && isWebLink(link)
          ? { sourceUrl: link }
          : {}),
        checkedAt: permissionOn,
        permissionOn,
      },
    ];
    // What is written later is what was checked here, never the file read again.
    if (copy) copies.push({ file, bytes });
  }
}
/**
 * The spreadsheet as the content file, with what was left out, what to look
 * at, and the photos to copy. `today` is the day it is read, in Belém.
 * `readPhoto` reads the owner's photos folder beside the content file; this
 * function reads nothing itself, and without it no photo is loaded.
 */
export function contentFromSheet(
  workbook: Workbook,
  today = todayInBelem(),
  readPhoto: PhotoReader = () => undefined,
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
  const kept = new Map<string, Place>();
  const placeTab = tab(workbook, "Places", PLACE_HEADINGS, ["Tips"]);
  placeOut.notes.push(...unknownNotes(placeTab));
  const placeList = places(placeTab, placeOut, kept, today);
  const boatTab = tab(workbook, "Boats", BOAT_HEADINGS, LATER_BOAT_HEADINGS);
  boatOut.notes.push(...unknownNotes(boatTab));
  const boatList = boats(boatTab, boatOut, today);
  const serviceTab = tab(workbook, "Moto-taxi", SERVICE_HEADINGS);
  serviceOut.notes.push(...unknownNotes(serviceTab));
  const serviceList = services(serviceTab, serviceOut, today);
  const copies: FromSheet["copies"] = [];
  const photoTab = tab(
    workbook,
    "Photos",
    PHOTO_HEADINGS,
    LATER_PHOTO_HEADINGS,
  );
  photoOut.notes.push(...unknownNotes(photoTab));
  photoRows(photoTab, kept, photoOut, today, readPhoto, copies);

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
    notes: [
      ...placeOut.notes,
      ...boatOut.notes,
      ...serviceOut.notes,
      ...photoOut.notes,
    ],
    copies,
  };
}
