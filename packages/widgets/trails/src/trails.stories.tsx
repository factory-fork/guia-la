import { ThemeProvider } from "@guia-la/ui";

import en from "../locales/en.json";
import { TrailsScreen } from "./screen";

const strings = en.widgets.trails;
export default { title: "Widgets/Trails", component: TrailsScreen };
export const Empty = {
  render: () => (
    <ThemeProvider>
      <TrailsScreen
        state="empty"
        t={(key) =>
          strings[key.split(".").at(-1) as keyof typeof strings] ?? key
        }
      />
    </ThemeProvider>
  ),
};
