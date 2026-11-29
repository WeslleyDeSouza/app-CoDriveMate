/** Marks the document so that everything above a native view is transparent. */
const CSS_CLASS = 'native-map';
let holders = 0;

/**
 * A native view lies behind the web view from now on. Returns what ends it; the
 * mark stays as long as anyone holds it.
 */
export function holdNativeLayer(): () => void {
  holders++;
  document.documentElement.classList.add(CSS_CLASS);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--holders === 0) document.documentElement.classList.remove(CSS_CLASS);
  };
}
