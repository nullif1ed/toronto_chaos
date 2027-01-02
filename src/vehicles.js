
// reload in seconds, spread in radians, blast radius. pen and dmg act on the
// materials in materials.js; power is used against response vehicle armour.
export const WEAPONS = {
  cannon120: { av: 380, car: 20, name: '120 mm main gun', reload: 3.2, shell: 320, radius: 8, pen: 5, dmg: 80, power: 12, flash: 5, sound: 'cannon', recoil: 1 },
  autocannon25: { av: 30, car: 20, name: '25 mm autocannon', reload: 0.3, shell: 420, radius: 2.6, pen: 3, dmg: 8, power: 2, flash: 2.2, sound: 'auto', recoil: 0.25 },
  chain30: { av: 28, car: 20, name: '30 mm chain gun', reload: 0.11, shell: 380, radius: 2.6, pen: 3, dmg: 8, power: 2, flash: 1.6, sound: 'auto', spread: 0.01 },
  grenade40: { av: 35, car: 20, name: '40 mm grenade launcher', reload: 0.35, shell: 110, drop: 9, radius: 3.5, pen: 2, dmg: 10, power: 2, flash: 1, sound: 'thump', spread: 0.012 },
  hmg: { av: 9, car: 9, name: '.50 cal M2 heavy MG', reload: 0.12, radius: 0.9, pen: 2, dmg: 2.5, power: 1, flash: 1.3, sound: 'hmg', spread: 0.006 },
  mg: { av: 3, car: 4, name: '7.62 mm machine gun', reload: 0.075, radius: 0.6, pen: 1, dmg: 1, power: 1, flash: 0.9, sound: 'mg', spread: 0.009 },
  coax: { av: 3, car: 4, name: '7.62 mm coaxial MG', reload: 0.075, radius: 0.6, pen: 1, dmg: 1, power: 1, flash: 0.9, sound: 'mg', spread: 0.004 },
  minigun: { av: 2.5, car: 3, name: '7.62 mm M134 minigun', reload: 0.025, radius: 0.8, pen: 1, dmg: 1, power: 1, flash: 1, sound: 'mini', spread: 0.015 },
  rockets: { av: 90, car: 20, name: '70 mm Hydra rockets', reload: 0.16, ammo: 14, refill: 5, shell: 190, radius: 6, pen: 4, dmg: 30, power: 8, flash: 1.5, sound: 'rocket', spread: 0.015, trail: true },
  missile: { av: 450, car: 20, name: 'Hellfire missile', reload: 2.5, shell: 160, radius: 11, pen: 5, dmg: 110, power: 20, flash: 2, sound: 'rocket', trail: true, guided: true },
  tow: { av: 320, car: 20, name: 'TOW anti-tank missile', reload: 4, shell: 150, radius: 9, pen: 5, dmg: 90, power: 14, flash: 2, sound: 'rocket', trail: true, guided: true },
};

// guns are [left mouse, right mouse, F]
export const VEHICLES = [
  { id: 'leopard', hp: 1400, resist: 0.05, name: 'Leopard 2A6M', nation: 'Canadian Army', type: 'Main battle tank', kind: 'tank', speed: 16, accel: 7, turn: 1.1, mass: 62, guns: ['cannon120', 'coax', 'hmg'], color: 0x4d5538, barrel: 6.4 },
  { id: 'abrams', hp: 1500, resist: 0.05, name: 'M1A2 Abrams', nation: 'US Army', type: 'Main battle tank', kind: 'tank', speed: 18, accel: 8, turn: 1.15, mass: 66, guns: ['cannon120', 'coax', 'hmg'], color: 0xa89467, barrel: 5.4 },
  { id: 'lav6', hp: 800, resist: 0.3, name: 'LAV 6.0', nation: 'Canadian Army', type: '8×8 APC', kind: 'wheeled', axles: 4, speed: 26, accel: 11, turn: 1.25, mass: 28, guns: ['autocannon25', 'coax', 'tow'], color: 0x47503a, barrel: 3.6 },
  { id: 'stryker', hp: 700, resist: 0.35, name: 'M1126 Stryker', nation: 'US Army', type: '8×8 APC', kind: 'wheeled', axles: 4, speed: 27, accel: 12, turn: 1.3, mass: 19, guns: ['hmg', 'grenade40', 'tow'], color: 0x6b6a4a, barrel: 1.8, rws: true },
  { id: 'tapv', hp: 600, resist: 0.4, name: 'TAPV', nation: 'Canadian Army', type: 'Armoured patrol vehicle (MRAP)', kind: 'wheeled', axles: 2, speed: 29, accel: 13, turn: 1.4, mass: 18, guns: ['grenade40', 'mg', 'hmg'], color: 0x525a41, barrel: 1.4, rws: true },
  { id: 'matv', hp: 600, resist: 0.4, name: 'Oshkosh M-ATV', nation: 'US Army', type: 'MRAP', kind: 'wheeled', axles: 2, speed: 30, accel: 14, turn: 1.45, mass: 15, guns: ['hmg', 'mg', 'grenade40'], color: 0xb39f74, barrel: 1.6, rws: true },
  { id: 'jltv', hp: 450, resist: 0.55, name: 'JLTV', nation: 'US Marine Corps', type: 'Light tactical vehicle', kind: 'wheeled', axles: 2, small: true, speed: 35, accel: 17, turn: 1.6, mass: 10, guns: ['hmg', 'minigun', 'tow'], color: 0x8f8160, barrel: 1.6, rws: true },
  { id: 'apache', hp: 500, resist: 0.5, name: 'AH-64E Apache', nation: 'US Army', type: 'Attack helicopter', kind: 'heli', speed: 55, accel: 22, turn: 1.8, mass: 8, guns: ['chain30', 'rockets', 'missile'], color: 0x3f4535 },
  { id: 'littlebird', hp: 320, resist: 0.9, name: 'AH-6 Little Bird', nation: 'US Army special ops', type: 'Light attack helicopter', kind: 'heli', small: true, speed: 62, accel: 30, turn: 2.4, mass: 3, guns: ['minigun', 'rockets', 'missile'], color: 0x24262a },
  { id: 'griffon', hp: 420, resist: 0.75, name: 'CH-146 Griffon', nation: 'Royal Canadian Air Force', type: 'Utility helicopter', kind: 'heli', utility: true, speed: 48, accel: 18, turn: 1.6, mass: 5, guns: ['minigun', 'rockets', 'hmg'], color: 0x4a5240 },
];
