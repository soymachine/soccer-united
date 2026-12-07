// legacy-profile.mjs — import FIRST in tests that validate the locked B1–B3
// look (ref scene, pixel tables, row budgets, motion metrics in px): switches
// src/game/pitch.js to the LEGACY scale profile (worldScale 1, pitchScale 1)
// before any other module of the test is evaluated (U1, D-U1-1).
import { setProfile } from '../../src/game/pitch.js';
setProfile('legacy');
