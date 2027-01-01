// hp: damage one wall section or part can absorb. pen: the weapon penetration
// needed to damage it at all.
// Penetration: 1 = 7.62 mm, 2 = .50 cal and 40 mm grenades, 3 = 25/30 mm cannon,
// 4 = rockets, 5 = 120 mm and anti-armour missiles.
export const MATERIALS = {
  glass: { hp: 1, pen: 1, debris: 0xbfe0ee },
  wood: { hp: 10, pen: 1, debris: 0x8a6238 },
  brick: { hp: 30, pen: 2, debris: 0x9c5941 },
  concrete: { hp: 70, pen: 3, debris: 0xb9b0a0 },
  steel: { hp: 90, pen: 3, debris: 0x59616a },
  metal: { hp: 24, pen: 2, debris: 0x6b7178 }, // thin street steel: posts and frames
};
