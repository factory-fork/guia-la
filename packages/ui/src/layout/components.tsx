import { View, type ViewProps, type ViewStyle } from "react-native";

import { LAYOUT } from "./layout";

/**
 * Views that layoutCss arranges on wide screens. On a phone, and in the native
 * apps, each is an ordinary View. The order of the children is the reading
 * order of the phone at every width.
 */

/** react-native-web turns dataSet into data- attributes; native ignores it. */
const data = (set: Record<string, string>) => ({ dataSet: set }) as object;

/** A view's own marks, beside the ones its caller spread on it. */
const marked = (props: object, set: Record<string, string>) =>
  data({ ...(props as { dataSet?: object }).dataSet, ...set });

/** A custom property for the stylesheet, which React Native's types lack. */
const variable = (name: string, value: number | string) =>
  ({ [name]: value }) as unknown as ViewStyle;

/** A width that grows with the text in it, so large text gets fewer columns. */
const inEm = (px: number) => `${px / 16}em`;

/**
 * A page's column: a phone's width, then as wide as the content gets, or with
 * `width="text"` as wide as running text gets.
 */
export function PageColumn({
  width = "content",
  style,
  ...props
}: ViewProps & { width?: "content" | "text" }) {
  return (
    <View
      {...props}
      {...marked(props, { layout: width === "text" ? "text" : "page" })}
      style={[
        { width: "100%", maxWidth: LAYOUT.phone, alignSelf: "center" },
        style,
      ]}
    />
  );
}

/** Its Column and FitColumn children go side by side from `from`. */
export function Columns({
  from = "medium",
  ...props
}: ViewProps & { from?: "medium" | "wide" }) {
  return <View {...props} {...marked(props, { layout: `columns-${from}` })} />;
}

/**
 * One of an equal share. A `sticky` one stays in view while its neighbor
 * scrolls, when the window is wide and tall enough.
 */
export function Column({
  sticky = false,
  text = false,
  ...props
}: ViewProps & { sticky?: boolean; text?: boolean }) {
  return (
    <View
      {...props}
      {...marked(props, {
        layout: "column",
        ...(sticky ? { sticky: "true" } : {}),
        ...(text ? { textColumn: "true" } : {}),
      })}
    />
  );
}

/**
 * A column no wider than lets a drawing of this width over height fit in the
 * window's height.
 */
export function FitColumn({
  ratio,
  style,
  ...props
}: ViewProps & { ratio: number }) {
  return (
    <View
      {...props}
      {...marked(props, { layout: "fit" })}
      style={[
        // As text: a number would get "px", and CSS could not multiply it.
        variable("--fit-ratio", String(ratio)),
        style,
      ]}
    />
  );
}

/**
 * From `medium`, as many columns of at least `min` pixels as fit. On a phone
 * its own style lays it out. Wrap rows made for the phone in GridRow, and an
 * empty filler in PhoneOnly.
 */
export function WrapGrid({
  min = 220,
  style,
  ...props
}: ViewProps & { min?: number }) {
  return (
    <View
      {...props}
      {...marked(props, { layout: "grid" })}
      style={[variable("--grid-min", inEm(min)), style]}
    />
  );
}

export function GridRow(props: ViewProps) {
  return <View {...props} {...marked(props, { layout: "grid-row" })} />;
}

export function PhoneOnly(props: ViewProps) {
  return <View {...props} {...marked(props, { layout: "phone-only" })} />;
}

/**
 * Around one horizontal ScrollView of cards: a sideways strip on a phone, a
 * grid from `medium`. A card's picture must be its first child.
 */
export function WrapStrip({
  min = 240,
  style,
  ...props
}: ViewProps & { min?: number }) {
  return (
    <View
      {...props}
      {...marked(props, { layout: "strip" })}
      style={[variable("--grid-min", inEm(min)), style]}
    />
  );
}

/**
 * From `medium`, its children go side by side while each gets `min` pixels,
 * and one under the other otherwise.
 */
export function WrapRow({
  min = 280,
  style,
  ...props
}: ViewProps & { min?: number }) {
  return (
    <View
      {...props}
      {...marked(props, { layout: "row" })}
      style={[variable("--item-min", inEm(min)), style]}
    />
  );
}

/** Spread on a view that stands off the window's edges from `medium`. */
export const inset = data({ inset: "true" });

/** Spread on a Pressable: what a mouse sees when it is over it. */
export const hoverFeedback = (kind: "card" | "link") => data({ hover: kind });

/** Spread on a dark band: its focus rings take a color that shows on it. */
export const onBarRing = data({ ring: "bar" });

/** Spread on a view of running text: it keeps the lines easy to read. */
export const textWidth = data({ text: "true" });

/** Spread on the parts of the places list and map that layoutCss arranges. */
export const placesMarks = {
  /** The list page, which puts the map beside the list. */
  page: data({ card: "page" }),
  /** The box of the cards and the lines around them. */
  list: data({ card: "list" }),
  /** The links under the list. */
  foot: data({ card: "foot" }),
  /** The map beside the list. */
  aside: data({ map: "aside" }),
  /** A drawn map with its credit. */
  still: data({ map: "still" }),
  /** The drawing itself. */
  drawing: data({ map: "drawing" }),
  /** A place's dot on a drawing. */
  pin: data({ map: "pin" }),
  /** The map page with its street map. */
  mapPage: data({ map: "page" }),
  /** The map page without one. */
  mapList: data({ map: "list" }),
  /** The card of the place picked on the street map. */
  mapCard: data({ map: "card" }),
  /** A sideways row of chips that wraps from `medium`. */
  kinds: data({ wrap: "kinds" }),
};

/** Spread on a drawing that gets round corners beside a column, from `medium`. */
export const roundedWide = data({ rounded: "true" });

/** Inside an onBarRing view: a light surface, whose rings keep the page's color. */
export const onPageRing = data({ ring: "page" });

/** Spread on a Pressable in a scroller, which would cut off an outside ring. */
export const insetRing = data({ ring: "inside" });

/**
 * Spread on a card that cuts off what sticks out of it: it draws the ring of
 * the link that fills it.
 */
export const cardRing = data({ ring: "card" });

/** Spread on a view whose pictures get round corners from `medium`. */
export const roundedPictures = data({ pictures: "round" });

/** Spread on a page's top drawing: round where it stands off the edges. */
export const heroMark = data({ hero: "true" });

/** Spread on a dark header's PageColumn: it lines up with the pages below. */
export const headerColumn = data({ header: "true" });

/** Spread on a band that stands beside a card, so both start at one height. */
export const padTop = data({ pad: "top" });

/**
 * Spread on a part whose inside moves when its answer comes. The browser keeps
 * the page in place by one thing in view; were that in here, the rest of the
 * page would move with it, under a visitor's finger (issue #287).
 */
export const unsteady = data({ steady: "false" });

/** Several marks on one view: a second dataSet would replace the first. */
export const marks = (...all: object[]) =>
  data(
    Object.assign(
      {},
      ...all.map((one) => (one as { dataSet?: object }).dataSet),
    ),
  );
