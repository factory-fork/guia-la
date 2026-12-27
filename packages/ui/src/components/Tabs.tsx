import { Pressable, View } from "react-native";

import { useTheme } from "../theme/ThemeProvider";
import { MIN_HIT_TARGET } from "./hitSlop";
import { Text } from "./Text";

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
}

/** One choice out of a few that shows the page's next part (issue #226). */
export function Tabs<Id extends string>({
  label,
  items,
  selected,
  onSelect,
  look = "switch",
  short = false,
}: TabsProps<Id>) {
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  // More than two long names don't fit beside each other on a phone.
  const stacked = look === "switch" && items.length > 2 && !short;
  return (
    <View
      role="tablist"
      aria-label={label}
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
      {items.map((item) => {
        const on = item.id === selected;
        return (
          <Pressable
            key={item.id}
            testID={`tab-${item.id}`}
            role="tab"
            aria-selected={on}
            onPress={() => onSelect(item.id)}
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
