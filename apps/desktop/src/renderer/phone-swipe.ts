// Keep touch events passive. Android can cancel pointer events as soon as
// WebView starts panning, even when the user is still moving horizontally.
const modal = 'dialog[open], [role="dialog"], [role="alertdialog"]';
const controls =
  'input, textarea, select, [contenteditable], [role="slider"], .rp-minute-bar, .touch-court';
const easing = "cubic-bezier(.2,.75,.25,1)";

type Point = Pick<Touch, "clientX" | "clientY">;
interface Drag {
  from: Point;
  id: number;
  overlay: Element | null;
  layer: HTMLElement | null;
  opening: boolean;
  moved: boolean;
}

export function allowsPhoneMotion() {
  return (
    document.documentElement.dataset.uiMotion !== "reduced" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function currentOverlay() {
  // The wheel is appended to the body, after any profile that opened it.
  return (
    document.querySelector("dialog.wheel-selector[open]") ??
    document.querySelector(modal)
  );
}

export function installPhoneSwipe(
  menu: HTMLDialogElement,
  home: boolean,
  commit: () => void
) {
  const controller = new AbortController();
  const options = { passive: true, signal: controller.signal };
  const shell = menu.closest<HTMLElement>(".app-shell");
  let drag: Drag | undefined;
  let settling: Animation | undefined;
  let suppressClick = false;
  let committing = false;

  function reset() {
    if (settling) {
      settling.onfinish = null;
      settling.cancel();
    }
    settling = undefined;
    const layer = drag?.layer;
    if (layer && drag?.moved) {
      layer.style.removeProperty("translate");
      delete layer.dataset.swiping;
      if (layer === shell) delete shell.parentElement?.dataset.backSwipe;
      if (drag.opening) menu.inert = false;
    }
    drag = undefined;
  }

  function begin(target: EventTarget | null, from: Point, id: number) {
    // Let a committed swipe finish before another gesture can act on
    // the outgoing page. A canceled drag can be restarted immediately.
    if (settling && committing) return;
    reset();
    suppressClick = false;
    if (!(target instanceof Element) || target.closest(controls)) return;
    // A panned table owns its entire return swipe, even if it reaches
    // the first column before the finger lifts.
    for (let el: Element | null = target; el; el = el.parentElement) {
      if (el.scrollLeft > 0) return;
    }
    const overlay = currentOverlay();
    const opening = home && !overlay;
    // Only move full-screen surfaces. Pickers and confirmations use
    // their existing cancellation behavior without moving the page below.
    const layer =
      opening || overlay === menu
        ? menu
        : overlay instanceof HTMLElement && overlay.matches(".phone-profile")
          ? overlay
          : overlay
            ? null
            : shell;
    drag = {
      from,
      id,
      overlay,
      opening,
      layer: allowsPhoneMotion() ? layer : null,
      moved: false
    };
  }

  function move(point: Point, id: number) {
    if (!drag || drag.id !== id || settling) return;
    const { from, layer, overlay, opening } = drag;
    const dx = point.clientX - from.clientX;
    const dy = Math.abs(point.clientY - from.clientY);
    if (!drag.moved) {
      if (Math.max(Math.abs(dx), dy) < 8) return;
      if (Math.abs(dx) < 2 * dy || (dx < 0 && overlay !== menu)) {
        reset();
        return;
      }
      drag.moved = true;
      suppressClick = true;
      if (!layer) return;
      layer.dataset.swiping = "";
      if (opening) {
        menu.inert = true;
        menu.scrollTop = 0;
      }
      if (layer === shell && shell.parentElement)
        shell.parentElement.dataset.backSwipe = "";
    }
    if (!layer) return;
    const offset = overlay === menu ? dx : Math.max(0, dx);
    layer.style.translate = opening
      ? `calc(-100% + ${offset}px)`
      : `${offset}px`;
  }

  function finish(point?: Point, id?: number) {
    if (!drag || settling || (point && id !== drag.id)) return;
    const { from, layer, opening, overlay, moved } = drag;
    const dx = point ? point.clientX - from.clientX : 0;
    const dy = point ? Math.abs(point.clientY - from.clientY) : 0;
    const distance = overlay === menu ? Math.abs(dx) : dx;
    const accept = distance >= window.innerWidth / 4 && distance >= 2 * dy;
    function settle() {
      reset();
      if (accept && currentOverlay() === overlay) commit();
    }
    if (!moved || !layer || !layer.style.translate) {
      settle();
      return;
    }
    const rest = opening ? "-100%" : "0px";
    const destination = opening ? "0px" : dx < 0 ? "-100%" : "100%";
    committing = accept;
    settling = layer.animate(
      [
        { translate: layer.style.translate },
        { translate: accept ? destination : rest }
      ],
      { duration: accept ? 155 : 180, easing, fill: "forwards" }
    );
    settling.onfinish = settle;
  }

  document.addEventListener(
    "touchstart",
    (event) => {
      const touch = event.touches[0];
      if (!touch || event.touches.length !== 1) finish();
      else begin(event.target, touch, touch.identifier);
    },
    options
  );
  document.addEventListener(
    "touchmove",
    (event) => {
      const touch = event.touches[0];
      if (touch) move(touch, touch.identifier);
    },
    options
  );
  document.addEventListener(
    "touchend",
    (event) => {
      const touch = event.changedTouches[0];
      finish(touch, touch?.identifier);
    },
    options
  );
  document.addEventListener("touchcancel", () => finish(), options);

  // Mouse and pen dragging share the same threshold and release behavior.
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (
        event.pointerType !== "touch" &&
        event.button === 0 &&
        event.isPrimary
      )
        begin(event.target, event, event.pointerId);
    },
    options
  );
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "touch" && event.buttons === 1)
        move(event, event.pointerId);
    },
    options
  );
  window.addEventListener(
    "pointerup",
    (event) => {
      if (event.pointerType !== "touch") finish(event, event.pointerId);
    },
    options
  );
  window.addEventListener(
    "pointercancel",
    (event) => {
      if (event.pointerType !== "touch") finish();
    },
    options
  );
  for (const type of ["dragstart", "selectstart"]) {
    document.addEventListener(
      type,
      (event) => {
        if (drag) event.preventDefault();
      },
      { signal: controller.signal }
    );
  }
  document.addEventListener(
    "click",
    (event) => {
      if (!suppressClick || !event.detail) return;
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true, signal: controller.signal }
  );
  window.addEventListener("blur", reset, options);
  window.addEventListener("resize", reset, options);
  window.addEventListener("dynasty-back", reset, {
    capture: true,
    signal: controller.signal
  });
  return () => {
    controller.abort();
    reset();
  };
}
