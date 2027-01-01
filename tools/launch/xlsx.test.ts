// Reading an .xlsx file without a library, on small archives built here.
import { deflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { readWorkbook } from "./xlsx";

/**
 * A small zip archive. The local header's sizes are 0, as a writer leaves
 * them when it streams a file, so the sizes have to come from the directory.
 * A `deflate` on an entry compresses that file.
 */
function zip(
  files: { name: string; text: string; deflate?: boolean }[],
): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, text, deflate } of files) {
    const data = Buffer.from(text);
    const packed = deflate ? deflateRawSync(data) : data;
    const fileName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt16LE(fileName.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(fileName.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, fileName, packed);
    directory.push(entry, fileName);
    offset += local.length + fileName.length + packed.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

/**
 * An .xlsx file from its tabs: the first is deflated, as Google Sheets sends
 * it. `properties` are what <workbook> says of itself, before its tabs.
 */
function workbook(
  sheets: [string, string][],
  shared?: string,
  properties = "",
): Buffer {
  const file = (n: number) => `worksheets/sheet${n + 1}.xml`;
  return zip([
    { name: "[Content_Types].xml", text: "<Types/>" },
    {
      name: "xl/workbook.xml",
      text: `<workbook xmlns="x" xmlns:r="y">${properties}<sheets>${sheets
        .map(
          ([name], n) =>
            `<sheet name="${name}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`,
        )
        .join("")}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      // The first target is relative to xl/, the second starts from the root.
      text: `<Relationships>${sheets
        .map(
          (_, n) =>
            `<Relationship Id="rId${n + 1}" Target="${n ? `/xl/${file(n)}` : file(n)}"/>`,
        )
        .join("")}</Relationships>`,
    },
    ...(shared === undefined
      ? []
      : [{ name: "xl/sharedStrings.xml", text: shared }]),
    // Google Sheets deflates the files it sends.
    ...sheets.map(([, xml], n) => ({
      name: `xl/${file(n)}`,
      text: xml,
      deflate: n === 0,
    })),
  ]);
}

const PLACES = `<worksheet xmlns="${MAIN}"><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Bom &amp; dia</t></is></c></row>
<row r="2"><c r="A2"><v>46384.0</v></c><c r="B2" t="b"><v>1</v></c><c r="C2" t="b"><v>0</v></c><c r="D2"><v></v></c><c r="E2" s="2"/><c r="F2" t="s"><v>9</v></c></row>
<row r="3"><c r="B3" t="str"><f>A1&amp;" more"</f><v>Result</v></c><c r="C3"><f>1+1</f><v>2</v></c></row>
<row r="4"/>
<row r="5"><c r="A5" t="s"><v>1</v></c><c r="B5" t="inlineStr"><is><t>a</t><t>b&#10;c</t></is></c></row>
</sheetData></worksheet>`;

const SHARED = `<sst><si><t>Praia &lt;de&gt; exemplo &#99;&#x61;f&#233; &amp;lt;</t></si>
<si><r><rPr><b/></rPr><t>Can</t></r><r><t xml:space="preserve">&#231;ota </t></r><rPh sb="0" eb="3"><t>kan</t></rPh><phoneticPr fontId="0"/></si>
<si><t/></si></sst>`;

const BOATS = `<worksheet><sheetData><row r="1"><c r="A1"><v>-1.24</v></c></row></sheetData></worksheet>`;

describe("readWorkbook", () => {
  it("reads each kind of cell, by tab, row and column letter", () => {
    const tabs = readWorkbook(
      workbook(
        [
          ["Places", PLACES],
          ["Bar &amp; Caf&#233;", BOATS],
        ],
        SHARED,
      ),
    );
    expect([...tabs.keys()]).toEqual(["Places", "Bar & Café"]);
    const places = tabs.get("Places");
    expect(places?.get(1)).toEqual({
      A: "Praia <de> exemplo café &lt;",
      B: "Bom & dia",
    });
    expect(places?.get(2)).toEqual({ A: "46384", B: "1", C: "0" });
    expect(places?.get(3)).toEqual({ B: "Result", C: "2" });
    expect(places?.has(4)).toBe(false);
    expect(places?.get(5)).toEqual({ A: "Cançota ", B: "ab\nc" });
    expect(tabs.get("Bar & Café")?.get(1)).toEqual({ A: "-1.24" });
  });

  // No real line has the area code 00.
  it.each([
    ["1.0", "1"],
    ["46384.0", "46384"],
    ["5500000000001.0", "5500000000001"],
    ["9.00000001E9", "9000000010"],
    ["1e3", "1000"],
    ["46384.5", "46384.5"],
    ["-1.24", "-1.24"],
    ["2", "2"],
  ])('reads the number "%s" in a plain cell as "%s"', (written, read) => {
    const sheet = `<worksheet><sheetData><row r="4"><c r="A4"><v>${written}</v></c></row></sheetData></worksheet>`;
    expect(
      readWorkbook(workbook([["Places", sheet]]))
        .get("Places")
        ?.get(4),
    ).toEqual({ A: read });
  });

  it("leaves the text of a text cell as it is, even when it looks like a number", () => {
    const sheet =
      '<worksheet><sheetData><row r="4"><c r="A4" t="s"><v>0</v></c><c r="B4" t="inlineStr"><is><t>9.00000001E9</t></is></c><c r="C4" t="str"><f>A1&amp;" more"</f><v>1.0</v></c></row></sheetData></worksheet>';
    const tabs = readWorkbook(
      workbook([["Moto-taxi", sheet]], "<sst><si><t>1.0</t></si></sst>"),
    );
    expect(tabs.get("Moto-taxi")?.get(4)).toEqual({
      A: "1.0",
      B: "9.00000001E9",
      C: "1.0",
    });
  });

  it("reads a file with no shared strings", () => {
    const tabs = readWorkbook(
      workbook([
        [
          "Start",
          `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Olá</t></is></c></row></sheetData></worksheet>`,
        ],
      ]),
    );
    expect(tabs.get("Start")?.get(1)).toEqual({ A: "Olá" });
  });

  it("refuses what isn't a spreadsheet", () => {
    const page = Buffer.from("<html>Sign in to see the file</html>");
    expect(() => readWorkbook(page)).toThrow("isn't a zip archive");
    expect(() => readWorkbook(page.subarray(0, 20))).toThrow(
      "isn't a zip archive",
    );
  });

  it("reads a shared string without its number as empty, not as the first one", () => {
    const sheet =
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v/></c><c r="B1" t="s"><v></v></c><c r="C1" t="s"><v>0</v></c></row></sheetData></worksheet>';
    const tabs = readWorkbook(
      workbook([["Moto-taxi", sheet]], "<sst><si><t>1</t></si></sst>"),
    );
    expect(tabs.get("Moto-taxi")?.get(1)).toEqual({ C: "1" });
  });

  it("counts a self-closing <si/> as one empty string, so the ones after it keep their numbers", () => {
    const sheet =
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row></sheetData></worksheet>';
    const tabs = readWorkbook(
      workbook(
        [["Moto-taxi", sheet]],
        "<sst><si><t>Nome</t></si><si/><si><t>Telefone</t></si></sst>",
      ),
    );
    // The empty one is B1, and not there.
    expect(tabs.get("Moto-taxi")?.get(1)).toEqual({ A: "Nome", C: "Telefone" });
  });

  const START =
    '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Olá</t></is></c></row></sheetData></worksheet>';

  it.each(["1", "true", "on"])(
    'refuses a workbook whose dates are counted from 1904 (date1904="%s")',
    (value) => {
      const file = workbook(
        [["Start", START]],
        undefined,
        `<workbookPr date1904="${value}"/>`,
      );
      expect(() => readWorkbook(file)).toThrow(
        "Save it with the 1900 date system",
      );
    },
  );

  it.each(["0", "false", "off", undefined])(
    'reads a workbook whose dates are counted from 1900 (date1904="%s")',
    (value) => {
      const properties =
        value === undefined ? "" : `<workbookPr date1904="${value}"/>`;
      expect(
        readWorkbook(workbook([["Start", START]], undefined, properties))
          .get("Start")
          ?.get(1),
      ).toEqual({ A: "Olá" });
    },
  );
});

describe("the kind of each cell", () => {
  it("says which cells hold a formula saved without its result", () => {
    const sheet =
      '<worksheet><sheetData><row r="4"><c r="A4"><f>1+1</f></c><c r="B4" t="str"><f>A1</f></c><c r="C4" t="b"><f>A1</f></c><c r="D4"><f t="shared" si="0"/><v></v></c><c r="E4" t="str"><f>""</f><v></v></c><c r="F4"><f>1+1</f><v>2</v></c><c r="G4" s="1"/></row></sheetData></worksheet>';
    const tab = readWorkbook(workbook([["Boats", sheet]])).get("Boats");
    expect(tab?.get(4)).toEqual({ F: "2" });
    expect([...(tab?.kinds ?? [])]).toEqual([
      ["A4", "unsaved"],
      ["B4", "unsaved"],
      ["C4", "unsaved"],
      ["D4", "unsaved"],
      ["F4", "number"],
    ]);
  });

  it("says whether a cell was text, a number or a boolean", () => {
    const sheet =
      '<worksheet><sheetData><row r="4"><c r="A4"><v>0.5</v></c><c r="B4" t="n"><v>1</v></c><c r="C4" t="b"><v>1</v></c><c r="D4" t="s"><v>0</v></c><c r="E4" t="inlineStr"><is><t>0.30</t></is></c><c r="F4" t="str"><f>A1</f><v>1</v></c></row></sheetData></worksheet>';
    const tab = readWorkbook(
      workbook([["Boats", sheet]], "<sst><si><t>1</t></si></sst>"),
    ).get("Boats");
    expect([...(tab?.kinds ?? [])]).toEqual([
      ["A4", "number"],
      ["B4", "number"],
      ["C4", "boolean"],
      ["D4", "text"],
      ["E4", "text"],
      ["F4", "text"],
    ]);
  });
});
