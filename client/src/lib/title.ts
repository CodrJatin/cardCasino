/** Blinks the browser tab title until the window is focused again. */
let titleTimer: ReturnType<typeof setInterval> | undefined;

export function flashTitle() {
  const base = document.title;
  let on = false;
  clearInterval(titleTimer);
  titleTimer = setInterval(() => {
    document.title = (on = !on) ? "● Your turn" : base;
  }, 900);
  const stop = () => {
    clearInterval(titleTimer);
    document.title = base;
    window.removeEventListener("focus", stop);
  };
  window.addEventListener("focus", stop);
}
