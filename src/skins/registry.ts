import type { Skin } from "./types";
import type { Entitlements } from "../commerce/entitlements";

const FONT = `"Nunito", ui-rounded, system-ui, -apple-system, "Segoe UI", sans-serif`;

export const SKINS: Skin[] = [
  {
    id: "orchard",
    name: "Orchard",
    requires: null,
    colors: {
      background: "#1d4d32",
      fieldDeep: "#123521",
      board: "#f6e7c8",
      boardBorder: "#e2cda3",
      text: "#fff6e5",
      textMuted: "#b9d2bd",
      fruit: "#e0412f",
      fruitHighlight: "rgba(255,255,255,0.35)",
      fruitLeaf: "#5aa83f",
      fruitText: "#fffaf0",
      stem: "#6b4423",
      selection: "#2f6fb0",
      selectionFill: "rgba(47,111,176,0.12)",
      selectionValid: "#2f9e5a",
      selectionValidFill: "rgba(47,158,90,0.18)",
      accent: "#f2b33d",
      danger: "#ff6a55",
      card: "#fff6e5",
      cardText: "#2a2118",
      cardMuted: "#7d6a55",
      cta: "#e0412f",
      ctaText: "#fffaf0",
      gold: "#f2b33d",
      frame: "#c58a4f",
      frameDark: "#8f5a2c",
      fire: "#ff7a1a",
    },
    frameStyle: "crate",
    fruit: { shape: "apple", radiusRatio: 0.43 },
    font: FONT,
  },
  {
    // Example premium skin: owning it is what removes ads (see catalog.ts).
    id: "midnight",
    name: "Midnight",
    requires: "skin:midnight",
    colors: {
      background: "#141831",
      fieldDeep: "#0a0c1c",
      board: "#1d2244",
      boardBorder: "#2c3366",
      text: "#eef0ff",
      textMuted: "#8f95c4",
      fruit: "#8a78ff",
      fruitHighlight: "rgba(255,255,255,0.30)",
      fruitLeaf: "#3fe0b0",
      fruitText: "#ffffff",
      stem: "#c9c2ff",
      selection: "#5cc8ff",
      selectionFill: "rgba(92,200,255,0.12)",
      selectionValid: "#3fe0b0",
      selectionValidFill: "rgba(63,224,176,0.18)",
      accent: "#5cc8ff",
      danger: "#ff6b8b",
      card: "#232857",
      cardText: "#eef0ff",
      cardMuted: "#9aa0d0",
      cta: "#8a78ff",
      ctaText: "#ffffff",
      gold: "#ffd166",
      frame: "#2c3366",
      frameDark: "#1a1f45",
      fire: "#5cc8ff",
    },
    frameStyle: "plain",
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
