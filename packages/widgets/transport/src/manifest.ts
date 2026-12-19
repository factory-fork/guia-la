import { defineWidget, WidgetManifest } from "@guia-la/widget-sdk";

export const manifest = defineWidget({
  id: "transport",
  version: "0.0.0",
  capabilities: [],
  nativeDeps: [],
  configSchema: WidgetManifest.pick({}),
  routes: [
    { pattern: "/widgets/transport", titleKey: "widgets.transport.title" },
  ],
  cards: [],
  stringKeys: [
    "widgets.transport.loading",
    "widgets.transport.empty",
    "widgets.transport.error",
    "widgets.transport.offline",
    "widgets.transport.title",
    "widgets.transport.next.heading",
    "widgets.transport.next.noneToday",
    "widgets.transport.next.nextService",
    "widgets.transport.next.noneScheduled",
    "widgets.transport.next.later",
    "widgets.transport.next.expired",
    "widgets.transport.next.invalid",
    "widgets.transport.day.today",
    "widgets.transport.day.tomorrow",
    "widgets.transport.route",
    "widgets.transport.operator",
    "widgets.transport.provenance",
  ],
  stories: ["src/transport.stories.tsx", "src/next-departure.stories.tsx"],
});
