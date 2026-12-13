import { ThemeProvider } from "@guia-la/ui";

import en from "../locales/en.json";
import { GuidesScreen } from "./screen";

const strings = en.widgets.guides;
export default { title: "Widgets/Guides", component: GuidesScreen };
export const Empty = {
  render: () => (
    <ThemeProvider>
      <GuidesScreen
        state="empty"
        t={(key) =>
          strings[key.split(".").at(-1) as keyof typeof strings] ?? key
        }
      />
    </ThemeProvider>
  ),
};
