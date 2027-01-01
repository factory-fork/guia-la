#!/usr/bin/env node
// pnpm launch:content <spreadsheet link or .xlsx file> [--out <file>]
//
// The owner's spreadsheet as the content file that pnpm launch:local takes
// (docs/runbooks/launch.md, section 2). The file is still the record, so the
// one that was there is kept beside the new one.
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  lstatSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import { parseCheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { UNREADABLE, contentFromSheet } from "./sheet-content.ts";
import type { PhotoReader } from "./sheet-content.ts";
import { readWorkbook } from "./xlsx.ts";
import type { Workbook } from "./xlsx.ts";

class Stopped extends Error {}

const GOOGLE_SHEET = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([^/?#]+)/;
const DOWNLOADED = "or download it as .xlsx and give that file";
const NOT_FROM_GOOGLE = `Google didn't send the spreadsheet. Let anyone with the link view it, ${DOWNLOADED}.`;

/** The spreadsheet's bytes, from Google or from a file. */
async function load(source: string, where: string): Promise<Buffer> {
  const id = GOOGLE_SHEET.exec(source)?.[1];
  if (id) {
    const response = await fetch(
      `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`,
    );
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.ok || bytes.subarray(0, 2).toString() !== "PK") {
      throw new Stopped(NOT_FROM_GOOGLE);
    }
    return bytes;
  }
  if (/^https?:\/\//.test(source)) {
    throw new Stopped(
      `"${source}" isn't a Google Sheets link. Copy it from the address bar, ${DOWNLOADED}.`,
    );
  }
  const path = resolve(where, source);
  if (!existsSync(path)) throw new Stopped(`there's no file at ${path}`);
  const bytes = readFileSync(path);
  if (bytes.subarray(0, 2).toString() !== "PK") {
    throw new Stopped(
      `${path} isn't an .xlsx file. In Google Sheets, use File > Download > Microsoft Excel (.xlsx).`,
    );
  }
  return bytes;
}

/** The spreadsheet's tabs, or one line on why these bytes aren't one. */
function read(bytes: Buffer): Workbook {
  try {
    return readWorkbook(bytes);
  } catch (error) {
    throw new Stopped(
      `this isn't a spreadsheet this command can read: ${(error as Error).message}`,
    );
  }
}

/** A path as the owner types it from where they ran the command. */
function shown(path: string, where: string): string {
  const from = relative(where, path);
  return from !== "" && !from.startsWith("..") ? from : path;
}

/** A path as it can be pasted into a shell: between quotes when a character of it needs that. */
function quoted(path: string): string {
  const safe = /^[\w@+.,:=/-]+$/.test(path) && !path.startsWith("~");
  return safe ? path : `'${path.replaceAll("'", "'\\''")}'`;
}

/** "1 place", "2 boats", "1 moto-taxi". */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** How many photos the content holds. */
function photosIn(content: unknown): number {
  const { places } = content as { places: { photos?: unknown[] }[] };
  return places.reduce((n, { photos }) => n + (photos?.length ?? 0), 0);
}

/** A list under its title, each line after a dash, or "nothing" when there's none. */
function say(title: string, lines: string[]): void {
  console.log(`\n${title}:`);
  for (const line of lines.length > 0 ? lines : ["nothing"]) {
    console.log(`- ${line}`);
  }
}

/** What a launch refuses in the file, one line each, in words where it has them. */
function problems(message: string): string[] {
  return message
    .replace(/^content file invalid: /, "")
    .split("; ")
    .map((problem) =>
      problem.endsWith("visitors need someone to report a mistake to")
        ? "fill in the name and the email on the Start tab"
        : problem,
    );
}

async function main(args: string[]): Promise<void> {
  const {
    positionals: [source],
    values,
  } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: "string" } },
  });
  if (!source) {
    throw new Stopped(
      "Use: pnpm launch:content <spreadsheet link or .xlsx file> [--out <file>]",
    );
  }
  // pnpm runs this from the repository's root; the owner may be elsewhere.
  const where = process.env.INIT_CWD ?? ".";
  // tools/launch/content/launch.json, from the repository's root. It is the
  // file docs/runbooks/launch.md names, and git ignores it.
  const out = values.out
    ? resolve(where, values.out)
    : join(import.meta.dirname, "content", "launch.json");
  // A link would send the file somewhere else, and only a regular file can be
  // kept and replaced. One that isn't there yet is made.
  let target;
  try {
    target = lstatSync(out, { throwIfNoEntry: false });
  } catch {
    target = undefined;
  }
  if (target && !target.isFile()) {
    throw new Stopped(
      `${shown(out, where)} is a link or isn't a regular file, so nothing was read or written. Name a file with --out, and run the command again`,
    );
  }
  // The owner's photos are beside the content file, in a folder named photos.
  // Only a file the Photos tab names is read, and only a regular file is a
  // photo: a link could lead anywhere out of the folder.
  const photosDir = join(dirname(out), "photos");
  // A link in its place would lead both the reading and the copies elsewhere.
  // A folder that isn't there, or can't be looked up, is left to the reading.
  let folder;
  try {
    folder = lstatSync(photosDir, { throwIfNoEntry: false });
  } catch {
    folder = undefined;
  }
  if (folder?.isSymbolicLink()) {
    throw new Stopped(
      `${shown(photosDir, where)} is a link to another place. Replace it with a real folder that holds the photos, and run the command again`,
    );
  }
  const readPhoto: PhotoReader = (name) => {
    // A file this user may not look up or read is one more photo that stays
    // out, with its row. Its path is never printed: the name may hold a number.
    let opened;
    try {
      // Opened once, and never through a link: what is checked is what is read,
      // whatever takes the name meanwhile. Without waiting, as a pipe would.
      opened = openSync(
        join(photosDir, name),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      return fstatSync(opened).isFile() ? readFileSync(opened) : null;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      // No file can have a name this long.
      if (["ENOENT", "ENOTDIR", "ENAMETOOLONG"].includes(code ?? "")) {
        return undefined;
      }
      // A link, or a socket.
      return code === "ELOOP" || code === "ENXIO" ? null : UNREADABLE;
    } finally {
      if (opened !== undefined) closeSync(opened);
    }
  };
  const { content, left, notes, copies } = contentFromSheet(
    read(await load(source, where)),
    // Today, in Belém.
    undefined,
    readPhoto,
  );
  const text = JSON.stringify(content, null, 2) + "\n";

  // Each photo is written before the content file names it, so one that can't
  // be written stops the command with the content file as it was. What is
  // written is what was checked, never the owner's file read again, and never
  // over a file that is there.
  for (const { bytes, file } of copies) {
    const target = join(photosDir, file);
    try {
      writeFileSync(target, bytes, { flag: "wx" });
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      // No such file was there when the spreadsheet was read, so it isn't this photo.
      if (code === "EEXIST") {
        throw new Stopped(
          `${shown(target, where)} was written while this command ran. Run the command again`,
        );
      }
      throw new Stopped(
        `the photo ${shown(target, where)} couldn't be written${code ? ` (${code})` : ""}. The content file is left as it was: fix that and run the command again`,
      );
    }
  }

  mkdirSync(dirname(out), { recursive: true });
  if (existsSync(out) && readFileSync(out, "utf8") !== text) {
    const stem = `${basename(out, extname(out))}-${new Date()
      .toISOString()
      .replaceAll(":", "-")}`;
    const extension = extname(out);
    let kept = join(dirname(out), `${stem}${extension}`);
    // The copy never replaces a file that is there, so two runs in one
    // millisecond each keep their own. The second takes a number.
    for (let n = 2; ; n++) {
      try {
        copyFileSync(out, kept, constants.COPYFILE_EXCL);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        kept = join(dirname(out), `${stem}-${n}${extension}`);
      }
    }
    console.log(`\nThe file that was there is kept as ${shown(kept, where)}`);
  }
  writeFileSync(out, text);

  const file = content as {
    places: unknown[];
    boats: unknown[];
    services: unknown[];
  };
  console.log(
    `\nWrote ${shown(out, where)}: ${count(file.places.length, "place", "places")}, ` +
      `${count(file.boats.length, "boat", "boats")}, ` +
      `${count(file.services.length, "moto-taxi", "moto-taxis")} and ` +
      `${count(photosIn(content), "photo", "photos")}.`,
  );
  say("Left out", left);
  say("Look at these", notes);

  const parsed = parseCheckedContent(content, "pt-BR");
  if (parsed.ok) {
    console.log(
      `\nLook at it on your own computer first:\n\n    pnpm launch:local --content ${quoted(shown(out, where))}`,
    );
  } else {
    console.log("\nA launch refuses this file until this is fixed:");
    for (const problem of problems(parsed.error.message)) {
      console.log(`- ${problem}`);
    }
    process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  // One line is enough for the owner; a stack isn't.
  const first = (error instanceof Error ? error.message : String(error)).split(
    "\n",
  )[0];
  console.error(`\n${first}`);
  process.exitCode = 1;
});
