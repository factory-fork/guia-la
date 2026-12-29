import { describe, expect, it } from "vitest";

import { telHref, whatsappHref } from "./tel";

describe("telHref", () => {
  it.each([
    ["+55 91 90000-0001", "tel:+5591900000001"],
    ["(91) 90000-0001", "tel:91900000001"],
    ["91.9000.0001", "tel:9190000001"],
  ])("dials %s as %s", (phone, href) => {
    expect(telHref(phone)).toBe(href);
  });

  it.each([null, undefined, "", "call me", "tel:+5591900000001", "12345"])(
    "offers no link for %j",
    (phone) => {
      expect(telHref(phone)).toBeNull();
    },
  );
});

describe("whatsappHref", () => {
  it("opens a chat with a number that has its country's code", () => {
    expect(whatsappHref("+55 91 90000-0001")).toBe(
      "https://wa.me/5591900000001",
    );
  });

  it.each([null, undefined, "", "(91) 90000-0001", "call me"])(
    "offers no link for %j",
    (phone) => {
      expect(whatsappHref(phone)).toBeNull();
    },
  );
});
