/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type GameState = 'START' | 'PLAYING' | 'PAUSED' | 'GAMEOVER';

export interface HighScore {
  score: number;
  wave: number;
  headshots: number;
  date: string;
}

export interface Weapon {
  name: string;
  level: number;
  ammo: number;
  maxAmmo: number;
  damage: number;
  reloadTime: number; // in milliseconds
  recoil: number;     // camera movement
  zoomLevel: number;  // FOV factor (e.g. 4x zoom is FOV / 4)
  fireRate: number;   // ms between shots
}

export interface GameStats {
  score: number;
  kills: number;
  headshots: number;
  wave: number;
  health: number;
  maxHealth: number;
  combo: number;
  maxCombo: number;
  totalShots: number;
  hits: number;
}

export interface HitEffect {
  x: number;
  y: number;
  text: string;
  isHeadshot: boolean;
  id: number;
}
