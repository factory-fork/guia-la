// @vitest-environment happy-dom
// The shared tabs as a screen reader and a keyboard meet them (review of
// #236). They are tested here because @guia-la/ui can't use the test helpers.
import { renderWithTheme } from "@guia-la/testing/render";
import { TabPanel, Tabs, Text, type TabsProps } from "@guia-la/ui";
import { act, useState } from "react";
import { Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ITEMS = [
  { id: "a", label: "Pier A" },
  { id: "b", label: "Pier B" },
  { id: "c", label: "Pier C" },
];

let view: ReturnType<typeof renderWithTheme> | undefined;
const onSelect = vi.fn();

function Page({
  look,
  items = ITEMS.slice(0, 2),
  first = "a",
}: Partial<TabsProps<string>> & { first?: string | null }) {
  const [selected, setSelected] = useState<string | null>(first);
  return (
    <>
      <Tabs
        label="Pier"
        look={look}
        items={items}
        selected={selected}
        onSelect={(id) => {
          onSelect(id);
          setSelected(id);
        }}
        panel="boats"
      />
      <TabPanel id="boats" selected={selected}>
        <Text>{`Boats of ${selected}`}</Text>
      </TabPanel>
    </>
  );
}

const show = (props: Parameters<typeof Page>[0] = {}) => {
  view = renderWithTheme(<Page {...props} />);
  document.body.append(view.container);
};
const tabs = () => [
  ...view!.container.querySelectorAll<HTMLElement>('[role="tab"]'),
];
const press = (key: string) => {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  });
  act(() => {
    document.activeElement!.dispatchEvent(event);
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keyup", { key, bubbles: true }),
    );
  });
  return event;
};
const focused = () => document.activeElement?.textContent;

beforeEach(() => onSelect.mockReset());
afterEach(() => {
  view?.unmount();
  view?.container.remove();
  view = undefined;
});

describe("Tabs", () => {
  it("ties each tab to the part of the page it shows", () => {
    show();
    const panel = view!.container.querySelector('[role="tabpanel"]')!;
    const [a, b] = tabs();
    expect(panel.textContent).toBe("Boats of a");
    expect(a!.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(a!.id);
    act(() => b!.click());
    expect(panel.textContent).toBe("Boats of b");
    expect(panel.getAttribute("aria-labelledby")).toBe(b!.id);
  });

  it("is one stop for the Tab key: the open tab, or the first while none is", () => {
    show({ first: "b" });
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([-1, 0]);
    view!.unmount();
    show({ first: null });
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([0, -1]);
  });

  it.each(["switch", "line"] as const)(
    "moves along a %s with the arrow keys and opens nothing on the way",
    (look) => {
      show({ look });
      tabs()[0]!.focus();
      expect(press("ArrowRight").defaultPrevented).toBe(true);
      expect(focused()).toBe("Pier B");
      press("ArrowRight");
      expect(focused()).toBe("Pier A");
      press("ArrowLeft");
      expect(focused()).toBe("Pier B");
      press("Home");
      expect(focused()).toBe("Pier A");
      press("End");
      expect(focused()).toBe("Pier B");
      // Up and down still scroll the page.
      expect(press("ArrowDown").defaultPrevented).toBe(false);
      expect(focused()).toBe("Pier B");
      expect(onSelect).not.toHaveBeenCalled();
    },
  );

  it("leaves the keys to the phone in an app, where every tab takes the focus", () => {
    const os = Platform.OS;
    Platform.OS = "android";
    try {
      show();
      expect(tabs().map((tab) => tab.tabIndex)).toEqual([0, 0]);
    } finally {
      Platform.OS = os;
    }
  });

  it("moves up and down where the tabs stand under each other", () => {
    show({ items: ITEMS });
    expect(
      view!.container
        .querySelector('[role="tablist"]')!
        .getAttribute("aria-orientation"),
    ).toBe("vertical");
    tabs()[0]!.focus();
    press("ArrowDown");
    expect(focused()).toBe("Pier B");
    press("ArrowUp");
    expect(focused()).toBe("Pier A");
  });

  it.each([" ", "Enter"])(
    "opens the focused tab once with the key %j",
    (key) => {
      show();
      tabs()[0]!.focus();
      press("ArrowRight");
      const event = press(key);
      expect(onSelect.mock.calls).toEqual([["b"]]);
      // A space would scroll the page.
      if (key === " ") expect(event.defaultPrevented).toBe(true);
    },
  );
});
