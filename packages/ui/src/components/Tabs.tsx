import { useRef, type ReactNode } from "react";
import { Platform, Pressable, View, type PressableProps } from "react-native";

import { useTheme } from "../theme/ThemeProvider";
import { MIN_HIT_TARGET } from "./hitSlop";
import { Text } from "./Text";

import { hoverFeedback } from "../layout/components";

export interface TabsProps<Id extends string> {
  /** What the tabs choose between, for a screen reader. */
  label: string;
  items: readonly { id: Id; label: string }[];
  selected: Id | null;
  onSelect: (id: Id) => void;
  /** `switch` is one filled bar; `line` is a row of words, one underlined. */
  look?: "switch" | "line";
  /** Three or more that are short in every language stay side by side. */
  short?: boolean;
  /** The id of the TabPanel that shows what the tabs choose between. */
  panel?: string;
}

const tabId = (panel: string, item: string) => `${panel}-tab-${item}`;

/**
 * What is for a browser only. A phone moves its own focus between the tabs
 * when a keyboard is attached, so there each of them must take it.
 */
const web = (props: {
  tabIndex?: 0 | -1;
  "aria-controls"?: string;
  "aria-orientation"?: "vertical";
  onKeyDown?: (event: { key: string; preventDefault: () => void }) => void;
}) => (Platform.OS === "web" ? props : {}) as PressableProps;

/** One choice out of a few that shows the page's next part (issue #226). */
export function Tabs<Id extends string>({
  label,
  items,
  selected,
  onSelect,
  look = "switch",
  short = false,
  panel,
}: TabsProps<Id>) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  // More than two long names don't fit beside each other on a phone.
  const stacked = look === "switch" && items.length > 2 && !short;
  const tabs = useRef(new Map<Id, { focus: () => void }>());
  // The tabs are one stop for the Tab key, and the arrows move between them
  // without opening any: opening a route asks the API for it.
  const stop = items.some((item) => item.id === selected)
    ? selected
    : items[0]?.id;
  const onKey = (index: number, key: string): boolean => {
    const last = items.length - 1;
    const to = {
      [stacked ? "ArrowDown" : "ArrowRight"]: index === last ? 0 : index + 1,
      [stacked ? "ArrowUp" : "ArrowLeft"]: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[key];
    const item = items[to ?? index]!;
    if (to !== undefined) tabs.current.get(item.id)?.focus();
    // The browser itself opens a focused tab with Enter only.
    else if (key === " ") onSelect(item.id);
    else return false;
    return true;
  };
  return (
    <View
      role="tablist"
      aria-label={label}
      {...(stacked ? web({ "aria-orientation": "vertical" }) : {})}
      style={
        look === "line"
          ? { flexDirection: "row", gap: spacing.xl }
          : {
              flexDirection: stacked ? "column" : "row",
              padding: spacing.xs,
              borderRadius: radius.xl,
              backgroundColor: colors.soft,
            }
      }
    >
      {items.map((item, index) => {
        const on = item.id === selected;
        return (
          <Pressable
            key={item.id}
            ref={(tab) => {
              if (tab) tabs.current.set(item.id, tab);
              else tabs.current.delete(item.id);
            }}
            testID={`tab-${item.id}`}
            {...hoverFeedback("card")}
            role="tab"
            aria-selected={on}
            onPress={() => onSelect(item.id)}
            {...(panel === undefined
              ? {}
              : {
                  id: tabId(panel, item.id),
                  ...web({ "aria-controls": panel }),
                })}
            {...web({
              tabIndex: item.id === stop ? 0 : -1,
              onKeyDown: (event) => {
                if (onKey(index, event.key)) event.preventDefault();
              },
            })}
            style={{
              minHeight: MIN_HIT_TARGET,
              justifyContent: "center",
              ...(look === "line"
                ? {
                    borderBottomWidth: 4,
                    borderColor: on ? colors.text : "transparent",
                  }
                : {
                    flexGrow: 1,
                    flexShrink: 1,
                    flexBasis: stacked ? "auto" : 0,
                    alignItems: "center",
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.xs,
                    borderRadius: radius.lg,
                    backgroundColor: on ? colors.bar : "transparent",
                  }),
            }}
          >
            <Text
              variant="label"
              style={{
                textAlign: "center",
                color:
                  look === "line"
                    ? on
                      ? colors.text
                      : colors.textMuted
                    : on
                      ? colors.onBar
                      : colors.text,
              }}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface TabPanelProps {
  /** The same id as the tabs' `panel`. */
  id: string;
  /** The open tab, which names this part of the page. */
  selected: string | null;
  children: ReactNode;
}

/** The part of the page that a row of Tabs changes. */
export function TabPanel({ id, selected, children }: TabPanelProps) {
  return (
    <View
      id={id}
      role="tabpanel"
      aria-labelledby={selected === null ? undefined : tabId(id, selected)}
    >
      {children}
    </View>
  );
}
