import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { ViewInstance } from "react-native";

import {
  cardFrames,
  linkFrames,
  nameFrames,
  photoFrames,
  summaryFrames,
  textFrames,
  TIMING,
  type Box,
  type Drawn,
} from "@/lib/card-movement";

/**
 * One movement of one card, asked for by use-featured-card.ts when the
 * visitor scrolls or points to another card.
 */
export type CardMove = {
  /** The card as it was drawn when the choice changed. */
  first: Drawn;
  /**
   * The card is about to move. `height` is where its own box settles, the
   * only size of it that may feed the choice from now on.
   */
  settled: (node: HTMLElement, width: number, height: number) => void;
  /** The card is still. */
  done: () => void;
};

type Node = RefObject<ViewInstance | null>;

/** What plays in a card, and for which movement. */
type Playing = { animations: Animation[]; move: CardMove } | null;

const element = (node: Node) => node.current as unknown as HTMLElement | null;

/** A length the browser reports, as a number. What is not one counts as 0. */
function lengthOf(node: Element, property: string): number {
  const style = getComputedStyle(node) as unknown as Record<string, string>;
  return Number.parseFloat(style[property] ?? "") || 0;
}

/**
 * The card as it is drawn now, in px from the top left of its link. Null
 * while a part of it is missing or not shown. Halfway through a movement
 * every box is between the two layouts.
 */
function read(card: Node, text: Node, gap: number): Drawn | null {
  const outer = element(card);
  const block = element(text);
  const link = block?.parentElement;
  const photo = link?.querySelector("img");
  const name = block?.querySelector('[role="heading"]');
  if (!outer || !block || !link || !photo || !name) return null;
  const base = link.getBoundingClientRect();
  if (base.width === 0 && base.height === 0) return null;
  const inside = (node: Element): Box => {
    const rect = node.getBoundingClientRect();
    return {
      left: rect.left - base.left,
      top: rect.top - base.top,
      width: rect.width,
      height: rect.height,
    };
  };
  const summary = block.querySelector('[data-testid^="summary-"]');
  return {
    card: { left: 0, top: 0, width: base.width, height: base.height },
    side: lengthOf(outer, "marginLeft"),
    corner: lengthOf(outer, "borderTopLeftRadius"),
    photo: inside(photo),
    text: inside(block),
    nameTop:
      name.getBoundingClientRect().top - block.getBoundingClientRect().top,
    nameSize: lengthOf(name, "fontSize"),
    nameLine: lengthOf(name, "lineHeight"),
    summary: summary
      ? {
          height: summary.getBoundingClientRect().height,
          above: lengthOf(summary, "marginTop"),
          shown: lengthOf(summary, "opacity"),
        }
      : { height: 0, above: -gap, shown: 0 },
  };
}

/** Ends what plays in the card where it is. The layout of React takes over. */
function stopPlaying(playing: RefObject<Playing>) {
  const current = playing.current;
  playing.current = null;
  for (const animation of current?.animations ?? []) animation.cancel();
  current?.move.done();
}

/**
 * Moves a card between its two layouts when the list asks for it (issue
 * #284), with the browser's own animation. Only this card and its parts are
 * drawn differently, nothing is written to the page, and when the movement
 * ends the card is the one React drew.
 *
 * A card that has to change at once (reduced motion, the keyboard, another
 * list or width) is never asked to move and shows its new layout directly.
 */
export function useCardMovement({
  large,
  move,
  register,
  width,
  gap,
}: {
  large: boolean;
  move: CardMove | undefined;
  /** The list asks how the card is drawn; null takes the question back. */
  register: ((read: () => Drawn | null) => void) | undefined;
  /** Width of the cards' box. Another one ends a movement at once. */
  width: number | undefined;
  /** Room between the lines of a text block. */
  gap: number;
}) {
  const card = useRef<ViewInstance>(null);
  const text = useRef<ViewInstance>(null);
  const playing = useRef<Playing>(null);

  // The list asks how the card is drawn when the choice changes. A card that
  // is gone answers that it is not drawn.
  useLayoutEffect(() => {
    register?.(() => read(card, text, gap));
    return () => register?.(() => null);
  });

  useLayoutEffect(() => {
    // What was playing ends here: the card shows where React put it.
    stopPlaying(playing);
    if (!move) return;
    const outer = element(card);
    const block = element(text);
    const last = read(card, text, gap);
    if (!outer || !block || !last || typeof outer.animate !== "function") {
      move.done();
      return;
    }
    const link = block.parentElement;
    const photo = link?.querySelector("img");
    const name = block.querySelector('[role="heading"]');
    const summary = block.querySelector('[data-testid^="summary-"]');
    if (!link || !photo || !name) {
      move.done();
      return;
    }
    // A card that closes loses its summary: at the end it takes no room.
    const settle = large
      ? last
      : { ...last, summary: { height: 0, above: -gap, shown: 0 } };
    const parts: [Element, Keyframe[]][] = [
      [outer, cardFrames(move.first, settle)],
      [link, linkFrames(move.first, settle)],
      [photo, photoFrames(move.first, settle)],
      [block, textFrames(move.first, settle)],
      [name, nameFrames(move.first, settle)],
    ];
    if (summary) parts.push([summary, summaryFrames(move.first, settle)]);
    // One clock for every part of both cards: all start together.
    const animations: Animation[] = [];
    try {
      for (const [node, frames] of parts) {
        animations.push(node.animate(frames, TIMING));
      }
    } catch {
      for (const animation of animations) animation.cancel();
      move.done();
      return;
    }
    playing.current = { animations, move };
    for (const animation of animations) {
      animation.onfinish = () => stopPlaying(playing);
    }
    move.settled(outer, last.card.width, last.card.height);
  }, [large, move, width, gap]);

  useEffect(() => () => stopPlaying(playing), [playing]);

  return { card, text };
}
