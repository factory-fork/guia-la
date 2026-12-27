import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { View } from "react-native";

import { cotijubaPreset, serraPreset } from "../theme/presets";
import { Band, BandTime } from "./Band";
import { ThemeStoryFrame } from "./story-frame";
import { Tabs } from "./Tabs";

/** Tabs in both looks, under the dark band. Fixture labels only (D-14). */
const items = [
  { id: "a", label: "From pier A" },
  { id: "b", label: "From pier B" },
];

function Copy({ count = 2 }: { count?: number }) {
  const [selected, setSelected] = useState("a");
  const all = [...items, { id: "c", label: "From the far pier C" }];
  return (
    <View style={{ gap: 16 }}>
      <Band>
        <BandTime>15:00</BandTime>
      </Band>
      <Tabs
        label="Pier"
        items={all.slice(0, count)}
        selected={selected}
        onSelect={setSelected}
      />
      <Tabs
        label="View"
        look="line"
        items={items}
        selected={selected}
        onSelect={setSelected}
      />
    </View>
  );
}

const meta: Meta<typeof Tabs> = {
  title: "Primitives/Tabs",
  component: Tabs,
};

export default meta;

type Story = StoryObj<typeof meta>;

/** Three long names stand under each other. */
export const Three: Story = {
  render: () => (
    <ThemeStoryFrame presetId={cotijubaPreset.id} mode="light">
      <Copy count={3} />
    </ThemeStoryFrame>
  ),
};

export const CotijubaLight: Story = {
  render: () => (
    <ThemeStoryFrame presetId={cotijubaPreset.id} mode="light">
      <Copy />
    </ThemeStoryFrame>
  ),
};

export const CotijubaDark: Story = {
  render: () => (
    <ThemeStoryFrame presetId={cotijubaPreset.id} mode="dark">
      <Copy />
    </ThemeStoryFrame>
  ),
};

export const SerraLight: Story = {
  render: () => (
    <ThemeStoryFrame presetId={serraPreset.id} mode="light">
      <Copy />
    </ThemeStoryFrame>
  ),
};

export const SerraDark: Story = {
  render: () => (
    <ThemeStoryFrame presetId={serraPreset.id} mode="dark">
      <Copy />
    </ThemeStoryFrame>
  ),
};
