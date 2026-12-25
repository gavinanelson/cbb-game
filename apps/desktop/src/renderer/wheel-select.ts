// Enhance the existing selects at the renderer boundary. Forms, labels,
// validation and React change handlers still belong to the native field.
const holdMs = 250;
const slop = 8;
export const wheelHitCushionX = 20;

export function inWheelArea(
  point: { clientX: number; clientY: number },
  bounds: { left: number; right: number; top: number; bottom: number },
  cushionX = wheelHitCushionX
): boolean {
  if (bounds.right <= bounds.left || bounds.bottom <= bounds.top) return false;
  return (
    point.clientX >= bounds.left - cushionX &&
    point.clientX <= bounds.right + cushionX &&
    point.clientY >= bounds.top &&
    point.clientY <= bounds.bottom
  );
}

function field(target: EventTarget | null): target is HTMLSelectElement {
  return (
    target instanceof HTMLSelectElement &&
    !target.multiple &&
    target.size <= 1 &&
    !target.matches(":disabled") &&
    target.options.length > 0
  );
}

export function nearestChoice(
  enabled: boolean[],
  position: number,
  direction: number
): number {
  let best = -1;
  let distance = Infinity;
  enabled.forEach((available, index) => {
    const gap = Math.abs(index - position);
    if (available && (gap < distance || (gap === distance && direction > 0))) {
      best = index;
      distance = gap;
    }
  });
  return best;
}

export function wheelBounds(
  center: number,
  height: number,
  row: number,
  index: number,
  count: number
) {
  const above = Math.min(2, index);
  const below = Math.min(2, count - 1 - index);
  return {
    top: Math.max(0, center - (above + 0.5) * row - 6),
    bottom: Math.min(height, center + (below + 0.5) * row + 6)
  };
}

function openWheel(select: HTMLSelectElement, keyboard = false) {
  const options = Array.from(select.options);
  const enabled = options.map((option) => !option.matches(":disabled"));
  if (!enabled.includes(true)) return;
  const rect = select.getBoundingClientRect();
  const center = rect.top + rect.height / 2;
  const initial = select.selectedIndex;
  let index = Math.max(0, initial);
  const label = select.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
  label?.querySelector("select")?.remove();
  const name =
    select.getAttribute("aria-label") ||
    label?.textContent?.trim() ||
    "Choose an option";

  const dialog = document.createElement("dialog");
  dialog.className = "wheel-selector";
  dialog.classList.toggle("keyboard", keyboard);
  dialog.setAttribute("aria-label", name);
  const list = document.createElement("div");
  list.tabIndex = 0;
  list.role = "listbox";
  list.setAttribute("aria-label", name);
  const track = document.createElement("div");
  track.className = "wheel-track";
  const rows = options.map((option, i) => {
    const item = document.createElement("div");
    item.id = "wheel-option-" + i;
    item.role = "option";
    item.textContent = option.label;
    if (!enabled[i]) item.setAttribute("aria-disabled", "true");
    track.append(item);
    return item;
  });
  list.append(track);
  dialog.append(list);
  // Match the field's text even when it sits against a screen edge or
  // has a different font and alignment from the surrounding page.
  const style = getComputedStyle(select);
  const align = style.textAlign;
  // Chromium's native menu adds an internal 4px text inset that isn't
  // included in the select's computed padding. Custom arrows omit it.
  const nativeMenu = style.appearance !== "none";
  const insetLeft =
    parseFloat(style.borderLeftWidth) +
    parseFloat(style.paddingLeft) +
    (nativeMenu ? 4 : 0);
  const insetRight =
    parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight);
  const arrow = nativeMenu ? 16 : 0;
  Object.assign(track.style, {
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    letterSpacing: style.letterSpacing,
    textTransform: style.textTransform,
    textAlign: align
  });
  const fieldWidth = Math.min(rect.width, window.innerWidth - 12);
  dialog.style.setProperty("--wheel-field", fieldWidth + "px");
  dialog.style.setProperty("--wheel-start", insetLeft + "px");
  dialog.style.setProperty("--wheel-end", insetRight + arrow + "px");
  dialog.style.setProperty("--wheel-center", center + "px");
  select.focus({ preventScroll: true });
  select.dataset.wheelOpen = "";
  document.body.append(dialog);
  track.classList.add("dragging");
  dialog.showModal();

  // Size each line independently. A long name can use spare room without
  // pulling every short option away from the field's own text origin.
  const sizes = rows.map((item) => item.getBoundingClientRect());
  const row = Math.ceil(Math.max(...sizes.map((size) => size.height)));
  const width = Math.max(...sizes.map((size) => size.width));
  const anchor =
    align === "center" ? 0.5 : align === "right" || align === "end" ? 1 : 0;
  const leftOf = (w: number) =>
    Math.max(
      6,
      Math.min(window.innerWidth - w - 6, rect.left + (rect.width - w) * anchor)
    );
  const left = leftOf(width);
  dialog.style.setProperty("--wheel-width", width + "px");
  dialog.style.setProperty("--wheel-left", left + "px");
  dialog.style.setProperty("--wheel-row", row + "px");
  rows.forEach((item, i) => {
    const w = sizes[i]!.width;
    item.style.width = w + "px";
    item.style.left = leftOf(w) - left + "px";
    item.style.top = i * row + "px";
  });

  let painted = -1;
  function paint(position: number) {
    // Only neighbors follow the fractional part of a drag. Keep enough
    // space around the center line for both labels at the halfway point.
    const pull = Math.max(-0.5, Math.min(0.5, index - position));
    track.style.setProperty("--wheel-pull", pull * row * 0.6 + "px");
    if (painted === index) return;
    track.style.setProperty("--wheel-shift", -index * row + "px");
    const previous = painted;
    painted = index;
    const { top, bottom } = wheelBounds(
      center,
      window.innerHeight,
      row,
      index,
      rows.length
    );
    dialog.style.setProperty("--wheel-top", top + "px");
    dialog.style.setProperty("--wheel-height", bottom - top + "px");
    list.style.setProperty("--wheel-slot", center - top - row / 2 + "px");
    list.setAttribute("aria-activedescendant", rows[index]!.id);
    rows.forEach((item, i) => {
      // Keyboard jumps and wheel steps must never animate a label
      // across the fixed selection. Neighbors on either side can slide.
      item.classList.toggle(
        "wheel-snap",
        i >= Math.min(previous, index) && i <= Math.max(previous, index)
      );
      item.setAttribute("aria-selected", String(i === index));
      item.classList.toggle("wheel-far", Math.abs(i - index) > 1);
    });
  }
  paint(index);
  // Establish the initial positions before enabling animated steps.
  track.getBoundingClientRect();
  track.classList.remove("dragging");

  const events = new AbortController();
  const { signal } = events;
  function close(commit = false) {
    if (signal.aborted) return;
    events.abort();
    delete select.dataset.wheelOpen;
    dialog.close();
    dialog.remove();
    const option = options[index];
    if (
      commit &&
      field(select) &&
      select.isConnected &&
      option &&
      select.options[index] === option &&
      !option.matches(":disabled") &&
      select.selectedIndex !== index
    ) {
      select.selectedIndex = index;
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  const cancel = () => close();
  dialog.addEventListener("cancel", cancel);
  dialog.addEventListener("close", cancel);
  window.addEventListener("resize", cancel, { signal });
  window.addEventListener("blur", cancel, { signal });
  window.addEventListener(
    "dynasty-back",
    (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    },
    { capture: true, signal }
  );
  const observer = new MutationObserver(() => {
    if (
      !select.isConnected ||
      !field(select) ||
      select.selectedIndex !== initial ||
      select.options.length !== options.length ||
      options.some(
        (option, i) =>
          select.options[i] !== option ||
          option.label !== rows[i]?.textContent ||
          enabled[i] === option.matches(":disabled")
      )
    )
      cancel();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  observer.observe(select, {
    attributes: true,
    characterData: true,
    subtree: true
  });
  signal.addEventListener("abort", () => observer.disconnect());

  function step(amount: number) {
    const direction = Math.sign(amount);
    let next = Math.max(0, Math.min(index + amount, rows.length - 1));
    while (next >= 0 && next < rows.length && !enabled[next]) next += direction;
    if (enabled[next]) {
      index = next;
      paint(index);
    }
  }

  let accumulated = 0;
  let lastWheel = 0;
  dialog.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (!inWheelArea(e, list.getBoundingClientRect())) return;
      if (
        e.timeStamp - lastWheel > 180 ||
        Math.sign(accumulated) !== Math.sign(e.deltaY)
      )
        accumulated = 0;
      lastWheel = e.timeStamp;
      accumulated += e.deltaMode ? Math.sign(e.deltaY) * row : e.deltaY;
      if (Math.abs(accumulated) >= row / 2) {
        step(Math.sign(accumulated));
        accumulated = 0;
      }
    },
    { passive: false }
  );

  let search = "";
  let typed = 0;
  dialog.addEventListener("keydown", (e) => {
    dialog.classList.add("keyboard");
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "Tab") {
      close(true);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    switch (e.key) {
      case "Escape":
        cancel();
        break;
      case "Enter":
      case " ":
        close(true);
        break;
      case "ArrowDown":
        step(1);
        break;
      case "ArrowUp":
        step(-1);
        break;
      case "PageDown":
        step(5);
        break;
      case "PageUp":
        step(-5);
        break;
      case "Home":
        index = enabled.indexOf(true);
        paint(index);
        break;
      case "End":
        index = enabled.lastIndexOf(true);
        paint(index);
        break;
      default:
        if (e.key.length !== 1) return;
        search =
          (e.timeStamp - typed < 700 ? search : "") + e.key.toLowerCase();
        typed = e.timeStamp;
        const match = options.findIndex(
          (o, i) => enabled[i] && o.label.toLowerCase().startsWith(search)
        );
        if (match !== -1) {
          index = match;
          paint(index);
        }
    }
  });

  function drag(from: number, distance: number) {
    const position = Math.max(
      enabled.indexOf(true),
      Math.min(from + distance / row, enabled.lastIndexOf(true))
    );
    index = nearestChoice(enabled, position, distance);
    track.classList.add("dragging");
    paint(position);
  }

  // Only an actual tap on the open dialog may commit a choice. Android
  // can send the opening tap's synthetic click to the newly visible dialog.
  let canTap = false;
  let outsidePointer: AbortController | undefined;
  signal.addEventListener("abort", () => outsidePointer?.abort());
  function settle() {
    canTap = false;
    track.classList.remove("dragging");
    paint(index);
  }
  // Only start dragging when the pointer begins over the wheel column (plus
  // a small horizontal hit cushion). Tapping outside commits the centered
  // option, while dragging outside leaves the wheel untouched.
  dialog.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    outsidePointer?.abort();
    outsidePointer = undefined;
    canTap = true;
    if (inWheelArea(event, list.getBoundingClientRect())) {
      follow(event, select, wheel);
      return;
    }
    const trackOutside = new AbortController();
    outsidePointer = trackOutside;
    const stopOutside = () => {
      trackOutside.abort();
      if (outsidePointer === trackOutside) outsidePointer = undefined;
    };
    window.addEventListener(
      "pointermove",
      (move) => {
        if (move.pointerId !== event.pointerId) return;
        if (
          Math.hypot(
            move.clientX - event.clientX,
            move.clientY - event.clientY
          ) >= slop
        ) {
          canTap = false;
          stopOutside();
        }
      },
      { signal: trackOutside.signal }
    );
    window.addEventListener(
      "pointerup",
      (up) => {
        if (up.pointerId === event.pointerId) stopOutside();
      },
      { signal: trackOutside.signal }
    );
    window.addEventListener(
      "pointercancel",
      (cancelled) => {
        if (cancelled.pointerId !== event.pointerId) return;
        canTap = false;
        stopOutside();
      },
      { signal: trackOutside.signal }
    );
  });
  dialog.addEventListener("click", (event) => {
    if (!canTap && event.detail > 0) return;
    canTap = false;
    const choice = rows.indexOf(event.target as HTMLDivElement);
    if (choice < 0) close(true);
    else if (enabled[choice]) {
      index = choice;
      close(true);
    }
  });
  const wheel = { drag, settle, close, index: () => index };
  return wheel;
}

// A quick swipe over a closed field belongs to the page. Only claim the
// touch after a deliberate hold, or inside the wheel hit area once open.
function follow(
  start: PointerEvent,
  select: HTMLSelectElement,
  wheel?: ReturnType<typeof openWheel>
) {
  const alreadyOpen = wheel !== undefined;
  const from = wheel?.index() ?? Math.max(0, select.selectedIndex);
  const events = new AbortController();
  const { signal } = events;
  const open = () =>
    (wheel ??=
      field(select) && select.isConnected ? openWheel(select) : undefined);
  const timer = alreadyOpen ? undefined : window.setTimeout(open, holdMs);
  function stop() {
    clearTimeout(timer);
    events.abort();
  }
  function cancel() {
    stop();
    wheel?.close();
  }
  let dragged = false;
  select.addEventListener(
    "touchmove",
    (e) => {
      if (wheel && e.cancelable) e.preventDefault();
    },
    { passive: false, signal }
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerId !== start.pointerId) return;
      const distance = start.clientY - e.clientY;
      if (!dragged && Math.abs(distance) < slop) return;
      if (!wheel && start.pointerType === "touch") {
        stop();
        return;
      }
      dragged = true;
      open()?.drag(from, distance);
    },
    { signal }
  );
  window.addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerId !== start.pointerId) return;
      stop();
      if (!dragged) open();
      else if (alreadyOpen) wheel?.settle();
      else wheel?.close(true);
    },
    { signal }
  );
  window.addEventListener(
    "pointercancel",
    (e) => {
      if (e.pointerId === start.pointerId) cancel();
    },
    { signal }
  );
  window.addEventListener("blur", cancel, { signal });
}

export function installWheelSelects() {
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (field(event.target) && event.isPrimary && event.button === 0) {
        event.preventDefault();
        follow(event, event.target);
      }
    },
    true
  );
  document.addEventListener(
    "mousedown",
    (event) => {
      if (field(event.target)) event.preventDefault();
    },
    true
  );
  document.addEventListener(
    "click",
    (event) => {
      if (!field(event.target)) return;
      event.preventDefault();
      // Label activation and assistive clicks don't have a pointer sequence.
      if (event.detail === 0) openWheel(event.target);
    },
    true
  );
  document.addEventListener("contextmenu", (event) => {
    if (field(event.target)) event.preventDefault();
  });
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        field(event.target) &&
        [" ", "Enter", "F4", "ArrowUp", "ArrowDown"].includes(event.key)
      ) {
        event.preventDefault();
        openWheel(event.target, true);
      }
    },
    true
  );
}
