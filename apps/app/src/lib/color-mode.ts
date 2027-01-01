import { Platform } from "react-native";

import type { ModeSetting } from "@guia-la/ui";

/**
 * The website is light for now (issue #297): its pages are exported once, in
 * light colors, and React keeps them, so following the system's dark mode
 * only recolored the parts drawn later. The native apps follow the system.
 */
export const colorModeSetting: ModeSetting =
  Platform.OS === "web" ? "light" : "system";
