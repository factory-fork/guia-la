/** Stub: the shared widths come next. */
export interface RingColors {
  focus: string;
  onBar: string;
}
export interface LayoutColors {
  light: RingColors;
  dark: RingColors;
}
export const LAYOUT: Readonly<Record<string, number>> = {};
export function layoutCss(colors: LayoutColors): string {
  return colors.light.focus.slice(0, 0);
}
