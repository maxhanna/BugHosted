export type Difficulty = "normal" | "nightmare" | "hell";

export type ItemQuality =
  | "low_quality"
  | "normal"
  | "superior"
  | "magic"
  | "rare"
  | "set"
  | "unique"
  | "crafted";

export interface ImbueCandidate {
  id: string;
  baseCode: string;
  category: "weapon" | "armor" | "jewelry" | "misc";
  quality: ItemQuality;
  sockets: number;
  ethereal: boolean;
  ilvl: number;
}

export function canImbueItem(item: ImbueCandidate): boolean {
  if (item.category !== "weapon" && item.category !== "armor") return false;
  if (item.sockets > 0) return false;
  return (
    item.quality === "low_quality" ||
    item.quality === "normal" ||
    item.quality === "superior"
  );
}

export function computeImbuedIlvl(charLevel: number): number {
  return Math.min(99, Math.floor(charLevel) + 4);
}
