/**
 * The shared widths of every page (issue #286), and the stylesheet built from
 * them. The pages are exported as HTML before any width is known, so the wide
 * layout is CSS alone: the views are marked by ./components and these rules
 * arrange them. Below `medium` nothing here touches a box.
 */
export const LAYOUT = {
  /** From this window width: tablets. */
  medium: 768,
  /** From this window width: things go side by side. */
  wide: 1024,
  /** The widest a page's content gets. */
  content: 1200,
  /** The widest running text gets. */
  text: 640,
  /** The column of a phone page. */
  phone: 480,
  /** Between columns. */
  gap: 24,
} as const;

/** What a window keeps above and below a drawing that must fit in it. */
const FIT_ROOM = 116;
/** A drawing that fits a very low window is never narrower than this. */
const FIT_LEAST = 360;

export interface RingColors {
  /** The focus ring on a page. */
  focus: string;
  /** The focus ring on a dark band. */
  onBar: string;
}

export interface LayoutColors {
  light: RingColors;
  dark: RingColors;
}

const from = (width: number, rules: string) =>
  `@media screen and (min-width: ${width}px) {\n${rules}\n}`;

const mark = (name: string) => `[data-layout="${name}"]`;

/**
 * The places list and its map. From `medium` every card is laid out alike,
 * whichever one the phone's list had made large. The list's other lines span
 * the grid. The drawn map beside it is for `wide` screens only.
 */
const placesCss = () => [
  `html [data-map="aside"] { display: none; }`,
  from(
    LAYOUT.medium,
    `html [data-card="card"] { margin-left: 0 !important; margin-right: 0 !important; border-radius: 28px !important; }
html [data-card="card"] > a { flex-direction: column !important; flex-grow: 1; }
html [data-card="card"] > a > img { width: 100% !important; height: auto !important; min-height: 0 !important; aspect-ratio: 4 / 3; }
html [data-card="card"] > a > div { flex: none !important; justify-content: flex-start !important; }
html [data-card="card"] [role="heading"] { font-size: 19px !important; line-height: 25px !important; }
html [data-card="summary"] { display: block !important; }
html [data-card="list"] > :not([data-card="card"]) { grid-column: 1 / -1; justify-self: start; width: 100%; max-width: ${LAYOUT.text}px; }
html [data-card="list"] > button, html [data-card="list"] > [role="button"] { width: auto; }
html [data-testid="still-map"] > :first-child { border-radius: 28px; overflow: hidden; }
html [data-wrap="kinds"] > div { flex-wrap: wrap; align-items: flex-start; row-gap: 8px; width: 100%; min-width: 0; }
html [data-wrap="kinds"] [role="radiogroup"] { flex: 1 1 0%; min-width: 0; flex-wrap: wrap !important; }
html [data-testid="places-map"] > div, html [data-testid="places-map-list"] > div { width: 100%; max-width: ${LAYOUT.content}px; align-self: center; }
html [data-testid="places-map"] [role="region"] { margin: 0 16px 16px; border-radius: 28px; overflow: hidden; }
html [data-testid="places-map-card"] > * { max-width: ${LAYOUT.text}px; }`,
  ),
  // A grid, not Columns: the list's box stays a child of the page's own box,
  // which the phone's list measures.
  from(
    LAYOUT.wide,
    `html [data-card="page"] { display: grid; grid-template-columns: minmax(0, 1fr) min(40%, 440px); column-gap: ${LAYOUT.gap}px; }
html [data-card="page"] > * { grid-column: 1 / -1; min-width: 0; }
html [data-card="page"] > [data-card="list"] { grid-column: 1; }
html [data-card="page"] > [data-map="aside"] { display: flex; grid-column: 2; align-self: start; padding-right: 16px; }`,
  ),
];

const rings = ({ focus, onBar }: RingColors) =>
  `html :focus-visible { outline: 3px solid ${focus}; outline-offset: 2px; }
html [data-ring="bar"] :focus-visible, html [data-testid="bottom-bar"] :focus-visible { outline-color: ${onBar}; }`;

/** Side by side, for either of the two ranges. */
const columns = (name: string) =>
  `html ${mark(name)} { flex-direction: row; align-items: flex-start; justify-content: center; gap: ${LAYOUT.gap}px; }
html ${mark(name)} > ${mark("column")} { flex: 1 1 0%; min-width: 0; }
html ${mark(name)} > ${mark("fit")} { flex: none; width: max(${FIT_LEAST}px, calc((100vh - ${FIT_ROOM}px) * var(--fit-ratio))); max-width: 52% !important; align-self: flex-start; }`;

export function layoutCss(colors: LayoutColors): string {
  return [
    rings(colors.light),
    `@media (prefers-color-scheme: dark) {\n${rings(colors.dark)}\n}`,
    `@media (hover: hover) {
html [data-hover] { cursor: pointer; }
html [data-hover="card"]:hover { filter: brightness(0.93); }
html [data-hover="link"]:hover { opacity: 0.72; }
}`,
    `@media (hover: hover) and (prefers-color-scheme: dark) {
html [data-hover="card"]:hover { filter: brightness(1.2); }
}`,
    from(
      LAYOUT.medium,
      `html ${mark("page")} { max-width: ${LAYOUT.content}px !important; }
html ${mark("text")} { max-width: ${LAYOUT.text}px !important; }
html ${mark("fit")} { width: 100%; max-width: max(${FIT_LEAST}px, calc((100vh - ${FIT_ROOM}px) * var(--fit-ratio))) !important; align-self: center; }
html [data-text="true"] { max-width: ${LAYOUT.text}px; }
html ${mark("grid")} { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--grid-min)), 1fr)); gap: 12px; }
html ${mark("grid-row")} { display: contents; }
html ${mark("phone-only")} { display: none; }
html ${mark("strip")} > div > div { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--grid-min), calc(50% - 8px)), 1fr)); column-gap: 16px; row-gap: 24px; width: 100%; }
html ${mark("strip")} > div > div > * { width: auto !important; min-width: 0; }
html ${mark("strip")} > div > div > * > img { width: 100% !important; height: auto !important; aspect-ratio: 4 / 3; }
html [data-inset="true"] { padding: 16px 16px 0; }
html ${mark("row")} > [data-testid="river"] { padding-top: 16px !important; }
html [data-testid="drawn-map"] { border-radius: 28px; overflow: hidden; }
html [data-testid="place-cover"] img, html [data-testid="place-photos"] { border-radius: 28px !important; }
html ${mark("row")} { flex-direction: row; flex-wrap: wrap; align-items: flex-start; gap: 16px; }
html ${mark("row")} > * { flex: 1 1 var(--item-min); min-width: 0; margin: 0 !important; border-radius: 28px !important; }
html [data-testid="site-header"] > ${mark("page")} { max-width: ${LAYOUT.content - 32}px !important; }`,
    ),
    // Until things go side by side, a column is as wide as text reads well.
    `@media screen and (min-width: ${LAYOUT.medium}px) and (max-width: ${LAYOUT.wide - 0.02}px) {
html ${mark("columns-wide")} > ${mark("column")} { width: 100%; max-width: ${LAYOUT.text}px; align-self: center; }
}`,
    from(
      LAYOUT.wide,
      `html ${mark("column")}[data-text-column="true"] { max-width: ${LAYOUT.text}px; }`,
    ),
    from(LAYOUT.medium, columns("columns-medium")),
    from(LAYOUT.wide, columns("columns-wide")),
    `@media screen and (min-width: ${LAYOUT.wide}px) and (min-height: 600px) {
html ${mark("column")}[data-sticky="true"] { position: sticky; top: 16px; max-width: max(${FIT_LEAST}px, calc((100vh - 140px) * 1.05)); }
}`,
    ...placesCss(),
  ].join("\n");
}
