// input.js — keyboard driving + the shared key state.
//
// Arrows or WASD: accelerate, brake/reverse, steer. Space: handbrake
// (drift). Enter: start. R: restart the race. M: mute. Arrow keys and
// space are prevented from scrolling the page.

export const KEYS = {
  up: false,
  down: false,
  left: false,
  right: false,
  handbrake: false,
};

const KEY_MAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'handbrake',
};

export function installKeyboard(onKey) {
  window.addEventListener('keydown', (e) => {
    const name = KEY_MAP[e.code];
    if (name) {
      KEYS[name] = true;
      e.preventDefault();
    }
    if (onKey) onKey(e.code, true);
  });
  window.addEventListener('keyup', (e) => {
    const name = KEY_MAP[e.code];
    if (name) KEYS[name] = false;
    if (onKey) onKey(e.code, false);
  });
  window.addEventListener('blur', () => {
    for (const k of Object.keys(KEYS)) KEYS[k] = false;
  });
}

// The driving input for this frame, from the key state.
export function driveInput() {
  return {
    throttle: KEYS.up ? 1 : 0,
    brake: KEYS.down ? 1 : 0,
    steer: (KEYS.left ? -1 : 0) + (KEYS.right ? 1 : 0),
    handbrake: KEYS.handbrake,
  };
}
