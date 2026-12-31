/**
 * The movement from one featured card to the next (issue #284): the two
 * frames the browser draws between, for every part of the two cards.
 *
 * Pure functions over measured boxes: no React and no DOM. The hooks that
 * measure and play them are use-card-movement.ts and use-featured-card.ts.
 * Why the reader's position stays safe is in
 * docs/features/feature-on-scroll/spec.md, position guarantee 7.
 */

/** About how long a card takes to open or close. */
export const MOVE_MS = 280;

/** One timing for every part of both cards. */
export const TIMING: KeyframeAnimationOptions = {
  duration: MOVE_MS,
  easing: "cubic-bezier(0.2, 0, 0, 1)",
};

export type Box = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * A card as drawn, in px from the top left of its link. Halfway through a
 * movement every box is between the two layouts.
 */
export type Drawn = {
  /** The link: its height is the card's. */
  card: Box;
  /** Room the card leaves at each of its sides. */
  side: number;
  /** Roundness of the card's corners. */
  corner: number;
  photo: Box;
  text: Box;
  /** Where the name starts inside the text block. */
  nameTop: number;
  /** The type of the name: its size and the height of one of its lines. */
  nameSize: number;
  nameLine: number;
  /** Its height with all its lines. */
  nameHeight: number;
  summary: {
    height: number;
    /** Room above the summary; below zero it gives room back. */
    above: number;
    /** How visible it is, from 0 to 1. */
    shown: number;
  };
};

type Values = Record<string, string | number>;

const px = (value: number) => `${value}px`;

/** Both ends of a change: what is drawn now, and where it goes. */
function frames(from: Values, to: Values, kept: Values = {}): Keyframe[] {
  return [
    { ...kept, ...from },
    { ...kept, ...to },
  ];
}

const boxValues = ({ left, top, width, height }: Box): Values => ({
  left: px(left),
  top: px(top),
  width: px(width),
  height: px(height),
});

/** The card itself. Its height is what the cards around it see. */
export function cardFrames(from: Drawn, to: Drawn): Keyframe[] {
  const values = ({ card, side, corner }: Drawn): Values => ({
    height: px(card.height),
    marginLeft: px(side),
    marginRight: px(side),
    borderRadius: px(corner),
  });
  return frames(values(from), values(to));
}

/** The link fills the card, so the whole card stays clickable while it moves. */
export function linkFrames(from: Drawn, to: Drawn): Keyframe[] {
  return frames(
    { height: px(from.card.height) },
    { height: px(to.card.height) },
  );
}

/** The photo goes from its old box to its new one, cut to fill it on the way. */
export function photoFrames(from: Drawn, to: Drawn): Keyframe[] {
  return frames(boxValues(from.photo), boxValues(to.photo), {
    position: "absolute",
    minHeight: "0px",
  });
}

/**
 * The name, the badge and the summary travel with the photo. The text block
 * starts its content where the name is, so nothing is pushed around by text
 * that wraps on the way.
 */
export function textFrames(from: Drawn, to: Drawn): Keyframe[] {
  const values = ({ text, nameTop }: Drawn): Values => ({
    ...boxValues(text),
    paddingTop: px(nameTop),
  });
  return frames(values(from), values(to), {
    position: "absolute",
    justifyContent: "flex-start",
  });
}

/**
 * The name changes from the small type to the large one. A name can have two
 * lines in one layout and one in the other: its box goes from one height to
 * the other, so what is under it slides and does not jump a line.
 */
export function nameFrames(from: Drawn, to: Drawn): Keyframe[] {
  // A line height the browser does not give in px is not changed.
  const lines = from.nameLine > 0 && to.nameLine > 0;
  const values = ({ nameSize, nameLine, nameHeight }: Drawn): Values => ({
    height: px(nameHeight),
    fontSize: px(nameSize),
    ...(lines ? { lineHeight: px(nameLine) } : {}),
  });
  return frames(values(from), values(to));
}

/**
 * The summary fades in and out and takes its room on the way, so the text
 * around it does not jump when it appears or goes.
 */
export function summaryFrames(from: Drawn, to: Drawn): Keyframe[] {
  const values = ({ summary }: Drawn): Values => ({
    height: px(summary.height),
    marginTop: px(summary.above),
    opacity: summary.shown,
  });
  return frames(values(from), values(to), {
    position: "static",
    overflow: "hidden",
  });
}
