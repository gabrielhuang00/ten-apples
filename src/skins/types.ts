/**
 * A skin is pure data. The renderer reads ONLY from the active skin — never
 * hard-code colours or shapes anywhere else. Adding a skin = adding an entry
 * to the registry; no game code changes.
 */
export interface Skin {
  id: string;               // e.g. "classic", "midnight"
  name: string;
  /** Entitlement required to use it. null = free for everyone. */
  requires: string | null;
  colors: {
    background: string;
    board: string;
    boardBorder: string;
    text: string;
    textMuted: string;
    fruit: string;          // fill
    fruitHighlight: string; // glossy spot
    fruitLeaf: string;
    fruitText: string;
    selection: string;      // drag rectangle stroke
    selectionFill: string;
    selectionValid: string; // stroke when sum === target
    selectionValidFill: string;
    accent: string;         // buttons, timer bar
    danger: string;         // timer low
    // Page / UI
    fieldDeep: string;      // darker edge of the background field
    card: string;           // cards and sheets on the field
    cardText: string;
    cardMuted: string;
    cta: string;            // main call-to-action
    ctaText: string;
    gold: string;           // highlights: streaks, bests, perfect
    stem: string;
    // Board frame
    frame: string;          // crate wood (or plain border)
    frameDark: string;      // plank seams / shadow
    fire: string;           // "on fire" glow and embers
  };
  frameStyle: "crate" | "plain";
  fruit: {
    shape: "apple" | "circle" | "square";
    radiusRatio: number;    // of cell size
  };
  font: string;             // CSS font family
}
