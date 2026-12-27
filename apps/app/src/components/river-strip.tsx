import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Text, useTheme } from "@guia-la/ui";

import boat from "../../assets/art/boat.svg";
import river from "../../assets/art/day-on-the-river.svg";
import sun from "../../assets/art/sun.svg";
import { Picture } from "@/components/picture";
import type { RiverStrip as Strip } from "@/lib/river-day";

const HEIGHT = 196;
/** Where the drawing has its water line, as a part of the height. */
const WATER = 150 / 216;
const LABEL_WIDTH = 92;
const BOAT = { width: 38, height: 17 };

const percent = (part: number) => `${part * 100}%` as const;
/** Where a label goes so that `half` its width stays inside at either end. */
const inside = (at: number, half: number) =>
  percent(Math.min(1 - half, Math.max(half, at)));

/**
 * The hours ahead as a strip of river under the day's own sky: the boats that
 * leave and the highs and lows of the tide. A flat water line on purpose, as
 * the table gives no height between its highs and lows.
 */
export function RiverStrip({ strip }: { strip: Strip }) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const { start, end, now, boats, tides } = strip;
  const hours = end - start;
  const label = [
    t("home.river"),
    ...boats.map(({ time }) => `${t("nav.boats")} ${time}`),
    ...tides.map(({ time, turn }) => `${t(`home.${turn}Tide`)} ${time}`),
  ].join(", ");
  // A shadow of the bar's color keeps the white text clear of a bright sky.
  const text = {
    color: tokens.colors.onBar,
    fontWeight: "700" as const,
    textAlign: "center" as const,
    textShadowColor: tokens.colors.bar,
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 0 },
  };
  const centered = {
    position: "absolute" as const,
    width: LABEL_WIDTH,
    marginLeft: -LABEL_WIDTH / 2,
    alignItems: "center" as const,
  };
  return (
    <View
      testID="river-strip"
      role="img"
      aria-label={label}
      style={{
        height: HEIGHT,
        borderRadius: tokens.radius.xl,
        overflow: "hidden",
      }}
    >
      <Picture
        source={river}
        fit="fill"
        alt=""
        style={{
          position: "absolute",
          top: 0,
          height: HEIGHT,
          left: percent(-start / hours),
          width: percent(24 / hours),
        }}
      />
      <View
        style={{
          position: "absolute",
          left: percent(now),
          top: 40,
          height: HEIGHT * WATER - 40,
          width: 2,
          marginLeft: -1,
          backgroundColor: tokens.colors.onBar,
        }}
      />
      <Picture
        source={sun}
        alt=""
        style={{
          position: "absolute",
          left: percent(now),
          top: 14,
          width: 26,
          height: 26,
          marginLeft: -13,
        }}
      />
      {boats.map(({ time, at, label: named }) => (
        <Fragment key={time}>
          {named ? (
            <View
              testID={`strip-time-${time}`}
              style={[
                centered,
                { left: inside(at, 0.07), top: HEIGHT * WATER - 40 },
              ]}
            >
              <Text variant="caption" style={text}>
                {time}
              </Text>
            </View>
          ) : null}
          <Picture
            source={boat}
            alt=""
            style={{
              ...BOAT,
              position: "absolute",
              left: percent(at),
              top: HEIGHT * WATER - 14,
              marginLeft: -BOAT.width / 2,
            }}
          />
        </Fragment>
      ))}
      {tides.map(({ time, at, turn }) => (
        <View
          key={time}
          style={[
            centered,
            {
              left: inside(at, 0.13),
              top: HEIGHT * WATER + 18,
            },
          ]}
        >
          <Text variant="caption" style={text}>
            {time}
          </Text>
          <Text variant="caption" style={text}>
            {t(`home.${turn}Tide`)}
          </Text>
        </View>
      ))}
    </View>
  );
}
