import type { Skin } from "./types";
import type { Entitlements } from "../commerce/entitlements";

const FONT = `ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", sans-serif`;

export const SKINS: Skin[] = [
  {
    id: "orchard",
    name: "Orchard",
    requires: null,
    colors: {
      background: "#f4efe6",
      board: "#fbf8f2",
      boardBorder: "#e3dacb",
      text: "#2b2622",
      textMuted: "#857a6e",
      fruit: "#e2483d",
      fruitHighlight: "rgba(255,255,255,0.38)",
      fruitLeaf: "#4f9a3a",
      fruitText: "#ffffff",
      selection: "#3a6ea5",
      selectionFill: "rgba(58,110,165,0.10)",
      selectionValid: "#2f9e5a",
      selectionValidFill: "rgba(47,158,90,0.16)",
      accent: "#2b2622",
      danger: "#e2483d",
    },
    fruit: { shape: "apple", radiusRatio: 0.42 },
    font: FONT,
  },
  {
    // Example premium skin — owning it is what removes ads (see catalog.ts).
    id: "midnight",
    name: "Midnight",
    requires: "skin:midnight",
    colors: {
      background: "#0f1220",
      board: "#161a2e",
      boardBorder: "#262c4a",
      text: "#e8ebff",
      textMuted: "#8a90b8",
      fruit: "#7c6cff",
      fruitHighlight: "rgba(255,255,255,0.30)",
      fruitLeaf: "#38d9a9",
      fruitText: "#ffffff",
      selection: "#5cc8ff",
      selectionFill: "rgba(92,200,255,0.10)",
      selectionValid: "#38d9a9",
      selectionValidFill: "rgba(56,217,169,0.16)",
      accent: "#7c6cff",
      danger: "#ff6b8b",
    },
    fruit: { shape: "circle", radiusRatio: 0.42 },
    font: FONT,
  },
];

export function getSkin(id: string): Skin {
  return SKINS.find((s) => s.id === id) ?? SKINS[0];
}

export function canUseSkin(skin: Skin, ent: Entitlements): boolean {
  return skin.requires === null || ent.has(skin.requires);
}
