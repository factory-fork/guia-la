// The text of an .xlsx file, read without a library: by tab, by row and by
// the letter of its column.
import { inflateRawSync } from "node:zlib";

/** What a cell was: a number cell's text and typed text can look the same. */
export type Kind = "text" | "number" | "boolean" | "unsaved";
/** `kinds` is by cell, such as "B4". A sheet built without it says nothing of them. */
export type Sheet = Map<number, Record<string, string>> & {
  kinds?: Map<string, Kind>;
};
export type Workbook = Map<string, Sheet>;

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;

/** Each file of the archive, by name. Only the central directory has true sizes. */
function unzip(bytes: Buffer): Map<string, string> {
  // The end record is at least 22 bytes from the end, before the comment.
  let end = -1;
  for (let at = bytes.length - 22; at >= 0; at--) {
    if (
      bytes.readUInt32LE(at) === END_OF_DIRECTORY &&
      at + 22 + bytes.readUInt16LE(at + 20) === bytes.length
    ) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new Error("this file isn't a zip archive");
  const files = new Map<string, string>();
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    if (bytes.readUInt32LE(at) !== DIRECTORY_ENTRY) {
      throw new Error("the zip archive is damaged");
    }
    const nameLength = bytes.readUInt16LE(at + 28);
    const name = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    const size = bytes.readUInt32LE(at + 20);
    const local = bytes.readUInt32LE(at + 42);
    // A local header's own sizes are 0 when the file was streamed, so only
    // its lengths say where the data starts.
    const start =
      local +
      30 +
      bytes.readUInt16LE(local + 26) +
      bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    const method = bytes.readUInt16LE(at + 10);
    if (method !== 0 && method !== 8) {
      throw new Error(
        `the zip archive compresses ${name} in a way this command can't read`,
      );
    }
    files.set(
      name,
      (method === 0 ? data : inflateRawSync(data)).toString("utf8"),
    );
    at +=
      46 +
      nameLength +
      bytes.readUInt16LE(at + 30) +
      bytes.readUInt16LE(at + 32);
  }
  return files;
}

const NAMED = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** Text as it sits between two XML tags, with its entities decoded once. */
function decode(xml: string): string {
  return xml.replace(
    /&#(x[0-9a-f]+|\d+);|&(lt|gt|amp|quot|apos);/gi,
    (entity, number: string | undefined, name: string | undefined) => {
      if (number === undefined) {
        return NAMED[name?.toLowerCase() as keyof typeof NAMED];
      }
      const point =
        number[0] === "x" ? parseInt(number.slice(1), 16) : Number(number);
      // A code point XML can't hold is left as written.
      const real =
        point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff);
      return real ? String.fromCodePoint(point) : entity;
    },
  );
}

/** The value of an attribute of one start tag, or "" when it isn't there. */
function attribute(tag: string, name: string): string {
  return decode(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "");
}

/** The text of a run of <t> tags, joined: a rich string is split into runs. */
function runs(xml: string): string {
  // <rPh> holds how a name is read aloud in Japanese; it isn't shown.
  const shown = xml.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g, "");
  return [...shown.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((text) => decode(text[1] ?? ""))
    .join("");
}

/** A number as the letters of a column: 1 is A, 27 is AA. */
function letters(number: number): string {
  const name = [];
  for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) {
    name.push(String.fromCharCode(((n - 1) % 26) + 65));
  }
  return name.reverse().join("");
}

/**
 * A number as its cell writes it, read plainly: "1.0" is "1" and
 * "9.00000001E9" is "9000000010". A decimal such as "46384.5" stays.
 */
function number(text: string): string {
  return /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)
    ? String(Number(text))
    : text;
}

/** What one cell holds. A formula's <f> comes first; its result is in <v>. */
function cellText(body: string, type: string, strings: string[]): string {
  const raw =
    type === "inlineStr"
      ? runs(body)
      : decode(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "");
  const text =
    type === "s"
      ? raw.trim() === ""
        ? ""
        : (strings[Number(raw)] ?? "")
      : type === "b"
        ? raw.trim() === "1"
          ? "1"
          : "0"
        : type === "inlineStr" || type === "str"
          ? raw
          : number(raw);
  // XML writes a line break as CRLF.
  return text.replace(/\r\n?/g, "\n");
}

/**
 * Whether a cell holds a formula that was saved without its result. Only a
 * text result can be empty and still be a result.
 */
function unsaved(body: string, type: string): boolean {
  if (!/<f[\s/>]/.test(body)) return false;
  const result = type === "str" ? /<v[\s/>]/ : /<v(?:\s[^>]*)?>[^<]+<\/v>/;
  return !result.test(body);
}

/** The kind a cell's "t" says. A cell without one holds a number. */
function cellKind(type: string): Kind {
  if (type === "b") return "boolean";
  return type === "" || type === "n" ? "number" : "text";
}

function readSheet(xml: string, strings: string[]): Sheet {
  const kinds = new Map<string, Kind>();
  const sheet: Sheet = Object.assign(new Map(), { kinds });
  let count = 0;
  // A self-closing <row/> or <c/> holds nothing, and its attributes end in "/".
  for (const row of xml.matchAll(/<row\b([^>]*[^/])?>([\s\S]*?)<\/row>/g)) {
    count++;
    const number = Number(/\sr="(\d+)"/.exec(row[1] ?? "")?.[1] ?? count);
    let column = 0;
    for (const cell of (row[2] ?? "").matchAll(
      /<c\b([^>]*[^/])?>([\s\S]*?)<\/c>/g,
    )) {
      column++;
      const tag = cell[1] ?? "";
      const letter = /\sr="([A-Z]+)\d+"/.exec(tag)?.[1] ?? letters(column);
      const type = attribute(tag, "t");
      // Such a cell has no text to give, and it isn't an empty one.
      if (unsaved(cell[2] ?? "", type)) {
        kinds.set(`${letter}${number}`, "unsaved");
        continue;
      }
      const text = cellText(cell[2] ?? "", type, strings);
      if (text === "") continue;
      const cells = sheet.get(number) ?? {};
      cells[letter] = text;
      kinds.set(`${letter}${number}`, cellKind(type));
      sheet.set(number, cells);
    }
  }
  return sheet;
}

/** The tabs of an .xlsx file: tab name -> row number -> column letter -> text. */
export function readWorkbook(bytes: Buffer): Workbook {
  const files = unzip(bytes);
  // A self-closing <si/> is one empty string: the ones after it keep their numbers.
  const strings = [
    ...(files.get("xl/sharedStrings.xml") ?? "").matchAll(
      /<si\b[^>]*\/>|<si\b[^>]*>([\s\S]*?)<\/si>/g,
    ),
  ].map((item) => runs(item[1] ?? ""));
  const book = files.get("xl/workbook.xml") ?? "";
  // Excel can count its days from 1904. Read as from 1900, each would be another day.
  const properties = /<workbookPr\b[^>]*>/.exec(book)?.[0] ?? "";
  if (/^(?:1|true|on)$/i.test(attribute(properties, "date1904"))) {
    throw new Error(
      "its dates are counted from 1904. Save it with the 1900 date system",
    );
  }
  // A relationship's target is relative to xl/, or absolute from the archive's root.
  const targets = new Map<string, string>();
  for (const [tag] of (files.get("xl/_rels/workbook.xml.rels") ?? "").matchAll(
    /<Relationship\b[^>]*>/g,
  )) {
    const target = attribute(tag, "Target").replace(/^\/?(?:xl\/)?/, "");
    targets.set(attribute(tag, "Id"), `xl/${target}`);
  }
  const workbook: Workbook = new Map();
  for (const [tag] of book.matchAll(/<sheet\b[^>]*>/g)) {
    const sheet = files.get(targets.get(attribute(tag, "r:id")) ?? "") ?? "";
    workbook.set(decode(attribute(tag, "name")), readSheet(sheet, strings));
  }
  return workbook;
}
