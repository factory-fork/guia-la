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
/** The width over the height of the destinations' drawn maps. */
const MAP_RATIO = 0.73;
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
 * The places list and its map. The list stays one column, as wide as text
 * reads well, and keeps featuring its cards. From `wide` the drawn map beside
 * it is shown. The map page gets the page's width. MapLibre's canvas is a
 * region inside the map's own one and keeps its place: the pins count on it.
 */
const placesCss = () => [
  from(
    LAYOUT.medium,
    `html [data-card="list"], html [data-card="foot"] { width: 100%; max-width: ${LAYOUT.text}px; align-self: center; }
html [data-card="list"] > [role="button"] { align-self: flex-start; }
html [data-map="drawing"], html [data-map="drawing"] > img { border-radius: 28px; }
html [data-wrap="kinds"] > div { flex-wrap: wrap; align-items: flex-start; row-gap: 8px; width: 100%; min-width: 0; }
html [data-wrap="kinds"] [role="radiogroup"] { max-width: 100%; flex-wrap: wrap !important; }
html [data-map="page"] > div, html [data-map="list"] > div { width: 100%; max-width: ${LAYOUT.content}px; align-self: center; }
html [data-map="page"] [role="region"]:not(canvas) { margin: 0 16px 16px; border-radius: 28px; overflow: hidden; }
html [data-map="page"] .maplibregl-ctrl-bottom-right { right: 20px; }
html [data-map="card"] > * { max-width: ${LAYOUT.text}px; }`,
  ),
  `@media screen and (min-width: ${LAYOUT.medium}px) and (prefers-reduced-motion: no-preference) {
html [data-map="pin"] { transition: transform 200ms; }
}`,
  // A grid, not Columns: the list's box stays a child of the page's own box,
  // which the list measures.
  from(
    LAYOUT.wide,
    `html [data-card="page"]:has(> [data-map="aside"]) { display: grid; grid-template-columns: minmax(0, ${LAYOUT.text}px) minmax(0, 1fr); column-gap: ${LAYOUT.gap}px; }
html [data-card="page"] > * { grid-column: 1 / -1; min-width: 0; }
html [data-card="page"]:has(> [data-map="aside"]) > [data-card="list"], html [data-card="page"]:has(> [data-map="aside"]) > [data-card="foot"] { grid-column: 1; align-self: start; }
html [data-card="page"] > [data-map="aside"] { display: flex !important; grid-column: 2; align-self: start; padding-right: 16px; }
html [data-map="list"] > div:has([data-map="still"]) { display: grid; grid-template-columns: minmax(0, 1fr) min(40%, 440px); grid-auto-flow: row dense; }
html [data-map="list"] > div:has([data-map="still"]) > * { grid-column: 1 / -1; min-width: 0; }
html [data-map="list"] > div > [data-map="still"]:not(:last-child) { grid-column: 2; align-self: start; position: sticky; top: 16px; width: calc(100% - 16px) !important; }
html [data-map="list"] > div:has([data-map="still"]) > :last-child { grid-column: 1; }`,
  ),
  // The map follows the list in lower windows than other sticky columns do:
  // it gets as narrow as it needs to be seen whole, under the page's header
  // and with its credit.
  `@media screen and (min-width: ${LAYOUT.wide}px) and (min-height: 480px) {
html [data-card="page"] > [data-map="aside"] { position: sticky; top: 16px; width: 100%; max-width: calc((100vh - 108px) * ${MAP_RATIO} + 16px); }
}`,
];

/**
 * Two tones, the other scheme's under this one's: a page can be painted light
 * while the system is dark, and one of the two shows on either.
 */
const rings = ({ focus, onBar }: RingColors, under: string) =>
  `html :focus-visible { outline: 3px solid ${focus}; outline-offset: 2px; box-shadow: 0 0 0 2px ${under}; }
html [data-ring="bar"] :focus-visible { outline-color: ${onBar}; }
html [data-ring="bar"] [data-ring="page"] :focus-visible { outline-color: ${focus}; }
html [data-ring="inside"]:focus-visible { outline-offset: -5px; border-radius: 28px; }
html [data-ring="card"], html [data-ring="card"] > * { scroll-margin: 16px; }
@supports selector(:has(*)) {
html [data-ring="card"] > :focus-visible { outline: none; box-shadow: none; }
html [data-ring="card"]:has(> :focus-visible) { outline: 3px solid ${focus}; outline-offset: 2px; box-shadow: 0 0 0 2px ${under}; }
}`;

/** Side by side, for either of the two ranges. */
const columns = (name: string) =>
  `html ${mark(name)} { flex-direction: row; align-items: flex-start; justify-content: center; gap: ${LAYOUT.gap}px; }
html ${mark(name)} > ${mark("column")} { flex: 1 1 0%; min-width: 0; }
html ${mark(name)} > ${mark("fit")} { flex: none; width: max(${FIT_LEAST}px, calc((100vh - ${FIT_ROOM}px) * var(--fit-ratio))); max-width: 52% !important; align-self: flex-start; }`;

/** The widest a sticky column gets in a window this tall. */
const stickyWidth = `max(${FIT_LEAST}px, calc((100vh - 140px) * 1.05))`;
/** One of two equal columns. */
const half = `calc(50% - ${LAYOUT.gap / 2}px)`;
const loneSticky = (width: string) =>
  `html ${mark("columns-wide")} > [data-sticky="true"]:only-child { max-width: ${width}; }`;

export function layoutCss(colors: LayoutColors): string {
  return [
    rings(colors.light, colors.dark.focus),
    `@media (prefers-color-scheme: dark) {\n${rings(colors.dark, colors.light.focus)}\n}`,
    // A finger gets the whole 44 px around a dot. A mouse gets the dot itself,
    // because the squares of two near dots overlap.
    `@media (hover: hover) and (pointer: fine) {
html [data-map="drawing"] > a { pointer-events: none !important; }
html [data-map="drawing"] > a > [data-map="pin"] { pointer-events: auto; cursor: pointer; }
}`,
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
html ${mark("strip")} > div > div { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(var(--grid-min), calc(50% - 8px)), 1fr)); column-gap: 16px !important; row-gap: 24px !important; width: 100%; }
html ${mark("strip")} > div > div > * { width: auto !important; min-width: 0; }
html ${mark("strip")} > div > div > * > img { width: 100% !important; height: auto !important; aspect-ratio: 4 / 3; }
html [data-inset="true"] { padding: 16px 16px 0; }
html ${mark("row")} > [data-pad="top"] { padding-top: 16px !important; }
html [data-pictures="round"] img, html [data-pictures="round"] > * { border-radius: 28px !important; }
html ${mark("row")} { flex-direction: row; flex-wrap: wrap; align-items: flex-start; gap: 16px; }
html ${mark("row")} > * { flex: 1 1 var(--item-min); min-width: 0; margin: 0 !important; border-radius: 28px !important; }
html ${mark("page")}[data-header="true"] { max-width: ${LAYOUT.content - 32}px !important; }`,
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
html ${mark("column")}[data-sticky="true"] { position: sticky; top: 16px; max-width: ${stickyWidth}; }
}`,
    ...placesCss(),
    // A drawing that stands in from the window's edges has round top corners,
    // and a column with no neighbor keeps a readable width.
    from(
      LAYOUT.medium,
      `html ${mark("page")} [data-hero="true"] { border-radius: 28px 28px 0 0; overflow: hidden; }
html [data-rounded="true"], html ${mark("page")} [data-hero="true"]:only-child { border-radius: 28px; overflow: hidden; }`,
    ),
    from(
      LAYOUT.wide,
      `html ${mark("columns-wide")} > ${mark("column")}:only-child { max-width: ${LAYOUT.text}px; }`,
    ),
    // A sticky column alone, as the weather's sky is until its forecast
    // comes, is as wide as it will be beside its neighbor.
    from(LAYOUT.wide, loneSticky(half)),
    `@media screen and (min-width: ${LAYOUT.wide}px) and (min-height: 600px) {\n${loneSticky(`min(${half}, ${stickyWidth})`)}\n}`,
  ].join("\n");
}
