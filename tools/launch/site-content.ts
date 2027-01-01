// The checked content file as the site build reads it: files in the shape of
// the app's fixtures, which Metro takes in their place (APP_CONTENT_DIR,
// apps/app/fixture-profile-resolver.cjs), and the photos.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { extname, join, relative } from "node:path";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import {
  destinations,
  placePhotoSchema,
  UI_LOCALES,
} from "../../packages/core/src/index.ts";
import type { Place } from "../../packages/core/src/index.ts";
import { CATEGORIES } from "./categories.ts";

/** Read and check the owner's content file. */
export function readContentFile(path: string): CheckedContent {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`can't read ${path}: ${(error as Error).message}`);
  }
  // Cotijuba is the one destination the launch build serves.
  const parsed = parseCheckedContent(raw, destinations.cotijuba.defaultLocale);
  if (!parsed.ok) throw new Error(parsed.error.message);
  if (parsed.value.destination !== "cotijuba") {
    throw new Error("the launch site is Cotijuba's: destination must say so");
  }
  return parsed.value;
}

/** Every JSON file the app's profile imports, from this content. */
export function siteContent(content: CheckedContent): Record<string, unknown> {
  const { id, name, defaultLocale, timeZone } =
    destinations[content.destination];
  const places: Place[] = content.places.map((row) => ({
    id: `${id}-${row.slug}`,
    slug: row.slug,
    category: row.category,
    location: row.location,
    source: row.source,
    sourceUrl: row.sourceUrl,
    license: row.license,
    verifiedAt: row.checkedAt,
    content: row.content,
    ...(row.offers && row.offers.length > 0 ? { offers: row.offers } : {}),
    ...(row.howToGetThere ? { howToGetThere: row.howToGetThere } : {}),
    ...(row.tips ? { tips: row.tips } : {}),
    // The permission's date is the owner's record, not the visitor's.
    photos: row.photos?.map((photo) => placePhotoSchema.strip().parse(photo)),
  }));
  const used = new Set<string>(places.map((place) => place.category));
  return {
    "destination.json": {
      id,
      name,
      defaultLocale,
      timeZone,
      locales: UI_LOCALES,
      source: "checked",
      contact: content.contact,
    },
    "categories.json": CATEGORIES.filter((category) => used.has(category.id)),
    "places.json": places,
    // The app reads these from the API.
    "boats.json": [],
    "tides.json": [],
  };
}

/** Write those files where APP_CONTENT_DIR will point. */
export function writeSiteContent(content: CheckedContent, dir: string): void {
  rmSync(dir, { recursive: true, force: true });
  const own = join(dir, content.destination);
  mkdirSync(own, { recursive: true });
  for (const [name, value] of Object.entries(siteContent(content))) {
    writeFileSync(join(own, name), JSON.stringify(value, null, 2) + "\n");
  }
}

/**
 * The heaviest photo the site takes. Visitors open it on the island's weak
 * signal, and "Save for offline" keeps every photo on the phone.
 */
export const MAX_PHOTO_BYTES = 500_000;

const JPEG = /^\xff\xd8\xff/;
const IMAGE_START: Record<string, RegExp> = {
  ".jpg": JPEG,
  ".jpeg": JPEG,
  ".png": /^\x89PNG\r\n\x1a\n/,
  ".webp": /^RIFF[^]{4}WEBP/,
};

/**
 * How EXIF, XMP and IPTC blocks begin in a JPEG, PNG or WebP. A camera or an
 * editor writes the place and the time of a photo there.
 */
const CAMERA_DATA = [
  "Exif\0\0",
  "eXIf",
  "EXIF",
  "http://ns.adobe.com/x",
  "XML:com.adobe.xmp",
  "XMP ",
  "Photoshop 3.0\0",
  "Raw profile type",
  // A PNG text entry's name, such as "exif:GPSLatitude".
  "exif:",
];

/** What is wrong with a photo, and what to do about it. */
export interface PhotoProblem {
  /** Said of the file: "isn't a .jpg image". */
  wrong: string;
  /** What to do, in a few words; "" when the wrong says enough. */
  fix: string;
}

const HOLDS_DATA: PhotoProblem = {
  wrong: "still holds camera data, which can say where and when it was taken",
  fix: "save a copy without it",
};

/**
 * Whether a PNG has a part that can say where or when it was taken: eXIf,
 * tIME or any text, which may be compressed, so the marks above can't see
 * into it. Only a plain text that names the software is let through.
 */
function hasPrivatePart(bytes: Buffer): boolean {
  if (!IMAGE_START[".png"]?.test(bytes.toString("latin1", 0, 16))) {
    return false;
  }
  for (let at = 8; at + 8 <= bytes.length;) {
    const type = four(bytes, at + 4);
    if (["eXIf", "tIME", "zTXt", "iTXt"].includes(type)) return true;
    const held = bytes.toString("latin1", at + 8, at + 17);
    if (type === "tEXt" && held !== "Software\0") return true;
    at += 12 + bytes.readUInt32BE(at);
  }
  return false;
}

/** A JPEG comment that only names the software that wrote the file. */
const SOFTWARE_COMMENT =
  /^(?:CREATOR: gd-jpeg|Lavc|Compressed by|Created with GIMP|File written by Adobe Photoshop)/;

/**
 * Whether a JPEG has, before its image data, a comment that may say anything,
 * such as where it was taken. Only a short line that names the software is
 * let through.
 */
function hasPrivateComment(bytes: Buffer): boolean {
  if (!JPEG.test(bytes.toString("latin1", 0, 16))) return false;
  for (let at = 2; at + 4 <= bytes.length;) {
    if (bytes[at] !== 0xff) return false;
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (marker === undefined || marker === 0xda || marker === 0xd9) break;
    // The start of the image, a pause and a restart have no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    const length = unsigned(bytes, at, 2, "be");
    if (length === undefined || length < 2) break;
    if (marker === 0xfe) {
      const comment = bytes.toString("latin1", at + 2, at + length);
      const plain =
        comment.length < 100 &&
        // gd ends its own with a line break.
        /^[\x20-\x7e]*\n?$/.test(comment) &&
        SOFTWARE_COMMENT.test(comment);
      if (!plain) return true;
    }
    at += length;
  }
  return false;
}

/**
 * Why the site can't take a photo, which the owner's spreadsheet and the site
 * build ask alike: it isn't the image its name says it is, it still holds
 * camera data (which can say where and when it was taken), or it is too
 * heavy for a weak signal. `file` names the photo: its ending says what kind
 * of image it must be. Undefined when the site takes it.
 */
export function photoProblem(
  file: string,
  bytes: Buffer,
): PhotoProblem | undefined {
  const kind = extname(file).toLowerCase();
  if (!IMAGE_START[kind]?.test(bytes.toString("latin1", 0, 16))) {
    return { wrong: `isn't a ${kind} image`, fix: "" };
  }
  if (CAMERA_DATA.some((mark) => bytes.includes(mark))) return HOLDS_DATA;
  if (hasPrivatePart(bytes) || hasPrivateComment(bytes)) return HOLDS_DATA;
  if (bytes.length > MAX_PHOTO_BYTES) {
    return {
      wrong: `has ${Math.ceil(bytes.length / 1000)} KB`,
      fix: `save a smaller copy, up to ${MAX_PHOTO_BYTES / 1000} KB`,
    };
  }
  return undefined;
}

/** Put the photos the places name into the export, at /photos/. */
export function copyPhotos(
  content: CheckedContent,
  photosDir: string,
  exportDir: string,
): void {
  for (const { file } of content.places.flatMap((row) => row.photos ?? [])) {
    const from = join(photosDir, file);
    if (!existsSync(from)) throw new Error(`the photo ${from} is missing`);
    const bytes = readFileSync(from);
    const problem = photoProblem(file, bytes);
    if (problem) {
      const said = [problem.wrong, problem.fix].filter(Boolean).join(": ");
      throw new Error(`the photo ${from} ${said}`);
    }
    cpSync(from, join(exportDir, "photos", file));
  }
}

interface Size {
  width: number;
  height: number;
}

/** The size as read, or undefined when a side is missing or zero: a browser could show nothing of it. */
function sized(
  width: number | undefined,
  height: number | undefined,
): Size | undefined {
  return width !== undefined && height !== undefined && width > 0 && height > 0
    ? { width, height }
    : undefined;
}

/** An unsigned number of `length` bytes, the big end first ("be") or the little end first ("le"); undefined when the file ends first. */
function unsigned(
  bytes: Buffer,
  at: number,
  length: number,
  end: "be" | "le",
): number | undefined {
  if (at + length > bytes.length) return undefined;
  return end === "be"
    ? bytes.readUIntBE(at, length)
    : bytes.readUIntLE(at, length);
}

/** The four letters at `at`, or fewer when the file ends first. */
const four = (bytes: Buffer, at: number) =>
  bytes.toString("latin1", at, at + 4);

/** Whether a marker opens a JPEG's frame, which says its size: C0 to CF, other than a Huffman table (C4), an extension (C8) and a table of conditions (CC). */
const FRAME = (marker: number) =>
  marker >= 0xc0 &&
  marker <= 0xcf &&
  marker !== 0xc4 &&
  marker !== 0xc8 &&
  marker !== 0xcc;

/** A JPEG's size, from the frame header that comes before its image data. */
function jpegSize(bytes: Buffer): Size | undefined {
  // Past the image's start, each part is its marker and then how long it is.
  let at = 2;
  while (at + 4 <= bytes.length) {
    // Fill bytes (FF) may stand before a marker, which starts with one too.
    if (bytes[at] !== 0xff) return undefined;
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at];
    // A marker is one byte, and then its length is two.
    if (marker === undefined || at + 3 > bytes.length) return undefined;
    at++;
    // The start of the image, a pause and a restart stand alone: they have no length.
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue;
    }
    // The image's data or its end follows: the frame should have come before.
    if (marker === 0xda || marker === 0xd9) return undefined;
    const length = unsigned(bytes, at, 2, "be");
    // A length counts its own two bytes.
    if (length === undefined || length < 2) return undefined;
    if (FRAME(marker)) {
      // A shorter frame can't hold the size: what follows is something else.
      if (length < 8) return undefined;
      // The frame holds its length, the sample precision, the height and the width.
      // A file that ends inside the frame, with its size already read, was cut short.
      if (at + length > bytes.length) return undefined;
      return sized(
        unsigned(bytes, at + 5, 2, "be"),
        unsigned(bytes, at + 3, 2, "be"),
      );
    }
    at += length;
  }
  return undefined;
}

/** A PNG's size, from the header that is its first part. */
function pngSize(bytes: Buffer): Size | undefined {
  const length = unsigned(bytes, 8, 4, "be");
  // The part holds 13 bytes and is called IHDR: the width, then the height.
  if (four(bytes, 12) !== "IHDR" || length !== 13) {
    return undefined;
  }
  // Each part ends with four bytes that check it. A file that ends before
  // they do, with the size already read, was cut short.
  if (8 + 4 + 4 + length + 4 > bytes.length) return undefined;
  return sized(unsigned(bytes, 16, 4, "be"), unsigned(bytes, 20, 4, "be"));
}

/** A WebP's size, from the first of its parts. */
function webpSize(bytes: Buffer): Size | undefined {
  // Past "RIFF", the size and "WEBP": four letters, the size, and what it holds.
  const type = four(bytes, 12);
  // The first part must be all in the file, and long enough to hold the size.
  const held = unsigned(bytes, 16, 4, "le");
  if (held === undefined || 20 + held > bytes.length) return undefined;
  if (held < (type === "VP8L" ? 5 : 10)) return undefined;
  if (type === "VP8 ") {
    // Three bytes that tag the frame and its start code, then 14 bits for each side.
    if (bytes.toString("latin1", 23, 26) !== "\x9d\x01\x2a") return undefined;
    const width = unsigned(bytes, 26, 2, "le");
    const height = unsigned(bytes, 28, 2, "le");
    if (width === undefined || height === undefined) return undefined;
    return sized(width & 0x3fff, height & 0x3fff);
  }
  if (type === "VP8L") {
    // A signature byte, then 14 bits of width and 14 of height, each written as one less.
    const bits = unsigned(bytes, 21, 4, "le");
    if (bits === undefined || bytes[20] !== 0x2f) return undefined;
    return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (type === "VP8X") {
    // Four bytes of flags, then each side in 3 bytes, written as one less.
    const width = unsigned(bytes, 24, 3, "le");
    const height = unsigned(bytes, 27, 3, "le");
    if (width === undefined || height === undefined) return undefined;
    return sized(width + 1, height + 1);
  }
  return undefined;
}

/**
 * The width and height a photo's file says of itself, read from its first
 * bytes: a JPEG's frame header, a PNG's IHDR, or the first part of a WebP
 * (VP8, VP8L or VP8X). No library reads the picture. Undefined when the
 * file is cut short, isn't such an image, says no size, or says zero. A
 * JPEG's frame and a PNG's header say how long they are: no size is read
 * unless the whole part is in the file, a PNG's with its check bytes. So
 * must the first part of a WebP be.
 */
export function imageSize(bytes: Buffer): Size | undefined {
  const start = bytes.toString("latin1", 0, 16);
  if (JPEG.test(start)) return jpegSize(bytes);
  if (IMAGE_START[".png"]?.test(start)) return pngSize(bytes);
  if (IMAGE_START[".webp"]?.test(start)) return webpSize(bytes);
  return undefined;
}

/** Refuse a site with a fixture anywhere in its pages or its code. */
export function refuseMadeUp(siteDir: string): void {
  for (const entry of readdirSync(siteDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !/\.(html|js|json|txt)$/.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    if (/\bfx-(?:cotijuba|serra)-\d{3}\b/.test(readFileSync(path, "utf8"))) {
      throw new Error(
        `made-up content reached the site: ${relative(siteDir, path)}`,
      );
    }
  }
}

/** Whether a PNG's parts run to its last one, IEND, each whole. */
function wholePng(bytes: Buffer): boolean {
  // Past the signature, each part is its length, its name, that much and a check.
  for (let at = 8; at + 12 <= bytes.length;) {
    const end = at + 12 + bytes.readUInt32BE(at);
    if (end > bytes.length) return false;
    if (four(bytes, at + 4) === "IEND") return true;
    at = end;
  }
  return false;
}

/** Whether a JPEG has its scan and, after it, the marker that ends the image. */
function wholeJpeg(bytes: Buffer): boolean {
  for (let at = 2; at + 4 <= bytes.length;) {
    if (bytes[at] !== 0xff) return false;
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++] ?? 0xd9;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    const length = unsigned(bytes, at, 2, "be");
    if (marker === 0xd9 || length === undefined || length < 2) return false;
    at += length;
    // In a scan's data an FF is never followed by D9. Bytes after the end are allowed.
    if (marker === 0xda) return bytes.indexOf("\xff\xd9", at, "latin1") >= 0;
  }
  return false;
}

/** Whether a JPEG, PNG or WebP is all there, and not cut short. */
export function isWholeImage(bytes: Buffer): boolean {
  const start = bytes.toString("latin1", 0, 16);
  if (JPEG.test(start)) return wholeJpeg(bytes);
  if (IMAGE_START[".png"]?.test(start)) return wholePng(bytes);
  // A WebP's header says how much follows its first 8 bytes.
  const held = unsigned(bytes, 4, 4, "le");
  return held !== undefined && 8 + held <= bytes.length;
}
