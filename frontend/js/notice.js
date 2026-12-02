// The app-wide notice (TD-044): one status region outside the tab panels, so
// a confirmation such as «Inmersión añadida a tu bitácora.» is seen and read
// whatever tab is open (Modern Web Guidance «persistent-toast-notifications»).
//
// - The live region (#app-notice-text, role="status") is always in the page
//   and only its text changes, so screen readers announce it reliably.
// - It is never shown behind a modal dialog: callers close theirs first.
// - It hides by itself after a while, except while the pointer or the focus
//   is on it; «Cerrar aviso» closes it at once. What it says is also visible
//   elsewhere (the list, Inicio), so missing it loses nothing.

const VISIBLE_MS = 8000;
// On touch screens :hover sticks after a tap, so only a real pointer pauses it.
const canHover = matchMedia("(hover: hover)");

export function createNotice(root = document.querySelector("#app-notice")) {
  const text = root.querySelector("#app-notice-text");
  const close = root.querySelector("#app-notice-close");
  let timer = 0;
  let returnFocus = null;

  // Closing the notice while focus is on it sends focus back where it was.
  function hide() {
    clearTimeout(timer);
    if (root.contains(document.activeElement)) {
      if (returnFocus?.isConnected) returnFocus.focus();
      else document.activeElement.blur();
    }
    root.removeAttribute("data-open");
    close.hidden = true;
    text.textContent = "";
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (root.matches(":focus-within") || (canHover.matches && root.matches(":hover"))) schedule();
      else hide();
    }, VISIBLE_MS);
  }

  // `type` is "success" (default) or "error".
  function show(message, type = "success") {
    if (!message) {
      hide();
      return;
    }
    root.dataset.type = type;
    root.dataset.open = "";
    close.hidden = false;
    // Emptied first so the same text twice in a row is announced again.
    text.textContent = "";
    requestAnimationFrame(() => { text.textContent = message; });
    schedule();
  }

  close.addEventListener("click", hide);
  root.addEventListener("focusin", (event) => {
    if (!root.contains(event.relatedTarget)) returnFocus = event.relatedTarget;
  });
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hide();
  });

  return { show, hide };
}
