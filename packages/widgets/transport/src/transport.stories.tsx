import { ThemeProvider } from "@guia-la/ui";

import en from "../locales/en.json";
import { TransportScreen } from "./screen";

const strings = en.widgets.transport;
export default { title: "Widgets/Transport", component: TransportScreen };
export const Empty = {
  render: () => (
    <ThemeProvider>
      <TransportScreen
        state="empty"
        t={(key) =>
          strings[key.split(".").at(-1) as keyof typeof strings] ?? key
        }
      />
    </ThemeProvider>
  ),
};
