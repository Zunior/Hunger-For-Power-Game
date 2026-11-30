// Made by scripts/import_models.py. Do not change it by hand: run that again.

/** A model the game is drawn with that somebody else made: what it is, who made it, its licence, and where it is from. */
export interface Credit {
  title: string;
  author: string;
  licence: 'CC0' | 'CC-BY';
  source: string;
}

/** Every model the game takes from a file, in the order the files are listed. */
export const CREDITS: readonly Credit[] = [
  { title: "Fantasy House", author: "Quaternius", licence: "CC0", source: "https://poly.pizza/m/BH2XHWUNmF" },
  { title: "Sickle", author: "Pichuliru", licence: "CC0", source: "https://poly.pizza/m/tQOrJKM3pz" },
  { title: "Axe", author: "CreativeTrio", licence: "CC0", source: "https://poly.pizza/m/OhZDdlrx29" },
  { title: "Short Sword", author: "joney_lol", licence: "CC-BY", source: "https://poly.pizza/m/8euoHHy9Le" },
  { title: "Bow", author: "Zsky", licence: "CC-BY", source: "https://poly.pizza/m/XkJVO6cACA" },
  { title: "Scythe", author: "FloopBadModels123", licence: "CC-BY", source: "https://poly.pizza/m/gEPfoXAXQf" },
  { title: "Sheep", author: "Poly by Google", licence: "CC-BY", source: "https://poly.pizza/m/dXBMV4AY2DL" },
  { title: "Windmill", author: "Pixel", licence: "CC-BY", source: "https://poly.pizza/m/9BIMVqxyHV" },
];
