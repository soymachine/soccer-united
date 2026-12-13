// The release version (D-U14-3): semver string, shown on the title screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GAME_VERSION } from '../src/version.js';

test('GAME_VERSION is MAJOR.MINOR.PATCH and the title screen uses it', () => {
  assert.match(GAME_VERSION, /^\d+\.\d+\.\d+$/);
  const src = readFileSync(new URL('../src/game/menus.js', import.meta.url), 'utf8');
  assert.ok(src.includes('GAME_VERSION'), 'menus.js draws GAME_VERSION');
});
