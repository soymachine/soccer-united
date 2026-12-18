// keyboard.js — keyboard state + an edge-event queue (S7 input).
//
//   const kb = createKeyboard(window);
//   kb.isDown('ArrowLeft')          // held, by KeyboardEvent.code (layout independent)
//   kb.drain((e) => ...)            // queued presses since the last drain: { code, key, repeat, shift }
//                                   // (U21: shift = Shift held: Shift+Tab, Shift+F10)
//   kb.lastUse                      // performance.now() of the last key event (touch overlay hides on keys)
//   kb.dispose()
//
// Game keys are preventDefault()ed so arrows/space never scroll the page;
// typing into a real <input> (the room-code field) is left alone.

/** Codes whose default browser action is suppressed. */
// U21: + F1 (browser help), ContextMenu, F10 (Shift+F10 = context menu), page keys (UI nav, never page scroll)
const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace', 'Tab',
  'F1', 'F10', 'ContextMenu', 'PageUp', 'PageDown', 'Home', 'End']);

export function createKeyboard(target = typeof window !== 'undefined' ? window : null, now = () => performance.now()) {
  const down = new Set();
  const queue = [];
  const kb = {
    lastUse: 0,
    isDown: (code) => down.has(code),
    /** Call fn for each queued press, then empty the queue. */
    drain(fn) { for (let i = 0; i < queue.length; i++) fn(queue[i]); queue.length = 0; },
    clear() { down.clear(); queue.length = 0; },
    dispose() {
      if (!target) return;
      target.removeEventListener('keydown', onDown);
      target.removeEventListener('keyup', onUp);
      target.removeEventListener('blur', onBlur);
    },
  };
  const typing = (e) => {
    const t = e.target, tag = t && t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA';
  };
  function onDown(e) {
    kb.lastUse = now();
    if (typing(e)) return;
    if (BLOCK.has(e.code)) e.preventDefault();
    if (e.ctrlKey || e.metaKey || e.altKey) return;      // leave browser shortcuts (Ctrl+V → paste event)
    down.add(e.code);
    if (queue.length < 64) queue.push({ code: e.code, key: e.key, repeat: e.repeat, shift: !!e.shiftKey });
  }
  function onUp(e) { kb.lastUse = now(); down.delete(e.code); }
  function onBlur() { down.clear(); }
  if (target) {
    target.addEventListener('keydown', onDown);
    target.addEventListener('keyup', onUp);
    target.addEventListener('blur', onBlur);
  }
  return kb;
}
