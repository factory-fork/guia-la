// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

import type { IconName } from "./icon";

/** Failure class served: a weather tile whose icon has no lines to draw. */

vi.mock("@/components/picture", () => ({
  Picture: ({ source }: { source: { uri: string } }) =>
    createElement("img", { src: source.uri }),
}));

const { Icon } = await import("./icon");

let handle: ReturnType<typeof renderWithTheme> | undefined;
afterEach(() => {
  handle?.unmount();
  handle = undefined;
});

describe("the weather's line icons", () => {
  it.each(["thermometer", "wind", "sun", "drop"])("draws %s", (name) => {
    handle = renderWithTheme(<Icon name={name as IconName} color="#000000" />);
    const src = handle.container.querySelector("img")!.getAttribute("src")!;
    const svg = atob(src.split(",")[1]!);
    expect(svg).toMatch(/<(path|circle|line)\b/);
    expect(svg).not.toContain("undefined");
  });
});
