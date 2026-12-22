/**
 * What to call the thing the app is open on, in sentences such as "saved on this phone":
 * a phone, a tablet or a computer (by its pointer and its shorter side).
 */
function kind(): 'phone' | 'tablet' | 'computer' {
  if (typeof matchMedia !== 'function') return 'phone';
  if (!matchMedia('(pointer: coarse)').matches) return 'computer';
  return Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone';
}

/** "phone", "tablet" or "computer". */
export const device = kind();
/** "this phone", "this tablet" or "this computer". */
export const here = `this ${device}`;
