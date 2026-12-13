import { ThemeProvider } from "@guia-la/ui";

import en from "../locales/en.json";
import { LocalServicesScreen } from "./screen";

const strings = en.widgets["local-services"];
export default {
  title: "Widgets/Local Services",
  component: LocalServicesScreen,
};
export const Empty = {
  render: () => (
    <ThemeProvider>
      <LocalServicesScreen
        state="empty"
        t={(key) =>
          strings[key.split(".").at(-1) as keyof typeof strings] ?? key
        }
      />
    </ThemeProvider>
  ),
};
