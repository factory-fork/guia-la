import { ThemeProvider } from "@guia-la/ui";

import en from "../locales/en.json";
import { TidesScreen } from "./screen";

const strings = en.widgets.tides;
export default { title: "Widgets/Tides", component: TidesScreen };
export const Empty = {
  render: () => (
    <ThemeProvider>
      <TidesScreen
        state="empty"
        t={(key) =>
          strings[key.split(".").at(-1) as keyof typeof strings] ?? key
        }
      />
    </ThemeProvider>
  ),
};
