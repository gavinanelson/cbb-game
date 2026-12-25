import { afterEach, describe, expect, it, vi } from "vitest";
import {
  installWheelSelects,
  inWheelArea,
  nearestChoice,
  wheelBounds,
  wheelHitCushionX
} from "./wheel-select.js";

class MockClassList {
  private readonly items = new Set<string>();
  add(...tokens: string[]) {
    for (const token of tokens) this.items.add(token);
  }
  remove(...tokens: string[]) {
    for (const token of tokens) this.items.delete(token);
  }
  toggle(token: string, force?: boolean) {
    const next = force ?? !this.items.has(token);
    if (next) this.items.add(token);
    else this.items.delete(token);
    return next;
  }
  contains(token: string) {
    return this.items.has(token);
  }
}

class MockStyle {
  private readonly props = new Map<string, string>();
  fontFamily = "system-ui";
  fontSize = "16px";
  fontWeight = "500";
  letterSpacing = "normal";
  textTransform = "none";
  textAlign = "left";
  appearance = "none";
  borderLeftWidth = "1px";
  borderRightWidth = "1px";
  paddingLeft = "8px";
  paddingRight = "8px";
  width = "";
  left = "";
  top = "";
  setProperty(name: string, value: string) {
    this.props.set(name, value);
  }
  getPropertyValue(name: string) {
    return this.props.get(name) ?? "";
  }
}

class MockElement extends EventTarget {
  readonly tagName: string;
  readonly classList = new MockClassList();
  readonly style = new MockStyle();
  readonly dataset: Record<string, string | undefined> = {};
  readonly children: MockElement[] = [];
  readonly attributes = new Map<string, string>();
  parentElement: MockElement | null = null;
  className = "";
  id = "";
  role = "";
  tabIndex = -1;
  textContent: string | null = "";
  isConnected = false;
  open = false;
  private rect = { left: 120, top: 200, width: 140, height: 40 };

  constructor(tagName: string) {
    super();
    this.tagName = tagName.toUpperCase();
  }

  setRect(rect: { left: number; top: number; width: number; height: number }) {
    this.rect = rect;
  }

  append(...nodes: MockElement[]) {
    for (const node of nodes) {
      node.parentElement = this;
      node.setConnected(this.isConnected);
      this.children.push(node);
    }
  }

  remove() {
    if (!this.parentElement) return;
    const siblings = this.parentElement.children;
    const idx = siblings.indexOf(this);
    if (idx >= 0) siblings.splice(idx, 1);
    this.parentElement = null;
    this.setConnected(false);
  }

  setConnected(value: boolean) {
    this.isConnected = value;
    for (const child of this.children) child.setConnected(value);
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }

  matches(selector: string) {
    if (selector === ":disabled") return this.attributes.has("disabled");
    return false;
  }

  focus() {}

  showModal() {
    this.open = true;
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  }

  getBoundingClientRect() {
    if (this.role === "listbox" && this.parentElement) {
      const parent = this.parentElement;
      const left = parseFloat(parent.style.getPropertyValue("--wheel-left"));
      const top = parseFloat(parent.style.getPropertyValue("--wheel-top"));
      const width = parseFloat(parent.style.getPropertyValue("--wheel-width"));
      const height = parseFloat(
        parent.style.getPropertyValue("--wheel-height")
      );
      if (
        !Number.isNaN(left) &&
        !Number.isNaN(top) &&
        !Number.isNaN(width) &&
        !Number.isNaN(height)
      ) {
        return {
          left,
          top,
          width,
          height,
          right: left + width,
          bottom: top + height
        };
      }
    }
    const { left, top, width, height } = this.rect;
    return {
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height
    };
  }
}

class MockOptionElement extends MockElement {
  label: string;
  constructor(label: string, disabled = false) {
    super("option");
    this.label = label;
    this.textContent = label;
    if (disabled) this.setAttribute("disabled", "");
  }
}

class MockSelectElement extends MockElement {
  multiple = false;
  size = 1;
  selectedIndex = 0;
  options: MockOptionElement[];
  labels: MockElement[] | null = null;

  constructor(choices: Array<{ label: string; disabled?: boolean }>) {
    super("select");
    this.options = choices.map(
      (c) => new MockOptionElement(c.label, c.disabled)
    );
  }
}

function makeEvent(type: string, props: Record<string, unknown> = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(
    event,
    Object.fromEntries(
      Object.entries(props).map(([key, value]) => [
        key,
        { value, configurable: true }
      ])
    )
  );
  return event;
}

function setupDomHarness() {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevHTMLSelect = globalThis.HTMLSelectElement;
  const prevGetComputedStyle = globalThis.getComputedStyle;
  const prevMutationObserver = globalThis.MutationObserver;

  const body = new MockElement("body");
  body.isConnected = true;

  const doc = new EventTarget() as EventTarget & {
    body: MockElement;
    createElement: (tag: string) => MockElement;
  };
  doc.body = body;
  doc.createElement = (tag: string) => {
    const el = new MockElement(tag);
    if (tag === "div") {
      el.setRect({ left: 0, top: 0, width: 140, height: 40 });
    }
    return el;
  };

  const win = new EventTarget() as EventTarget & {
    innerWidth: number;
    innerHeight: number;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
  };
  win.innerWidth = 390;
  win.innerHeight = 844;
  win.setTimeout = globalThis.setTimeout.bind(globalThis);
  win.clearTimeout = globalThis.clearTimeout.bind(globalThis);

  class MockMutationObserver {
    observe() {}
    disconnect() {}
  }

  Object.defineProperty(globalThis, "window", {
    value: win,
    configurable: true
  });
  Object.defineProperty(globalThis, "document", {
    value: doc,
    configurable: true
  });
  Object.defineProperty(globalThis, "HTMLSelectElement", {
    value: MockSelectElement,
    configurable: true
  });
  Object.defineProperty(globalThis, "getComputedStyle", {
    value: (el: MockElement) => el.style,
    configurable: true
  });
  Object.defineProperty(globalThis, "MutationObserver", {
    value: MockMutationObserver,
    configurable: true
  });

  installWheelSelects();

  const createSelect = (
    choices: Array<{ label: string; disabled?: boolean }>,
    initialIndex = 0
  ) => {
    const select = new MockSelectElement(choices);
    select.selectedIndex = initialIndex;
    select.setAttribute("aria-label", "Conference");
    select.setRect({ left: 120, top: 200, width: 140, height: 40 });
    body.append(select);
    return select;
  };

  const getDialog = () =>
    body.children.find((child) => child.tagName === "DIALOG");

  const openByTap = (select: MockSelectElement) => {
    doc.dispatchEvent(
      makeEvent("pointerdown", {
        target: select,
        isPrimary: true,
        button: 0,
        pointerId: 1,
        pointerType: "touch",
        clientX: 160,
        clientY: 220
      })
    );
    win.dispatchEvent(
      makeEvent("pointerup", {
        pointerId: 1,
        pointerType: "touch",
        clientX: 160,
        clientY: 220
      })
    );
    const dialog = getDialog();
    if (!dialog) throw new Error("Expected wheel dialog to open");
    const list = dialog.children[0]!;
    const track = list.children[0]!;
    const rows = track.children;
    return { dialog, list, track, rows };
  };

  const cleanup = () => {
    Object.defineProperty(globalThis, "window", {
      value: prevWindow,
      configurable: true
    });
    Object.defineProperty(globalThis, "document", {
      value: prevDocument,
      configurable: true
    });
    Object.defineProperty(globalThis, "HTMLSelectElement", {
      value: prevHTMLSelect,
      configurable: true
    });
    Object.defineProperty(globalThis, "getComputedStyle", {
      value: prevGetComputedStyle,
      configurable: true
    });
    Object.defineProperty(globalThis, "MutationObserver", {
      value: prevMutationObserver,
      configurable: true
    });
  };

  return { win, doc, body, createSelect, getDialog, openByTap, cleanup };
}

describe("wheel selection", () => {
  it("snaps on half a row in the direction of travel", () => {
    const positions = [true, true, true, true];
    expect(nearestChoice(positions, 1.49, 1)).toBe(1);
    expect(nearestChoice(positions, 1.5, 1)).toBe(2);
    expect(nearestChoice(positions, 1.5, -1)).toBe(1);
  });

  it("skips unavailable options, including at the ends", () => {
    const choices = [false, true, false, true, false];
    expect(nearestChoice(choices, 0, -1)).toBe(1);
    expect(nearestChoice(choices, 2, 1)).toBe(3);
    expect(nearestChoice(choices, 2, -1)).toBe(1);
    expect(nearestChoice(choices, 4, 1)).toBe(3);
    expect(nearestChoice([false], 0, 1)).toBe(-1);
  });

  it("keeps two neighbors on either side and trims empty space at the ends", () => {
    expect(wheelBounds(200, 812, 48, 3, 7)).toEqual({ top: 74, bottom: 326 });
    expect(wheelBounds(200, 812, 48, 0, 2)).toEqual({ top: 170, bottom: 278 });
    expect(wheelBounds(200, 812, 48, 1, 2)).toEqual({ top: 122, bottom: 230 });
  });

  it("clips the wheel to the screen without moving the field", () => {
    expect(wheelBounds(26, 812, 48, 4, 9)).toEqual({ top: 0, bottom: 152 });
    expect(wheelBounds(786, 812, 48, 4, 9)).toEqual({ top: 660, bottom: 812 });
  });

  it("checks pointer bounds against the wheel column plus horizontal cushion", () => {
    const bounds = { left: 120, right: 260, top: 114, bottom: 326 };
    expect(wheelHitCushionX).toBe(20);
    expect(inWheelArea({ clientX: 190, clientY: 220 }, bounds)).toBe(true);
    expect(inWheelArea({ clientX: 100, clientY: 220 }, bounds)).toBe(true);
    expect(inWheelArea({ clientX: 99, clientY: 220 }, bounds)).toBe(false);
    expect(inWheelArea({ clientX: 280, clientY: 220 }, bounds)).toBe(true);
    expect(inWheelArea({ clientX: 281, clientY: 220 }, bounds)).toBe(false);
    expect(inWheelArea({ clientX: 190, clientY: 114 }, bounds)).toBe(true);
    expect(inWheelArea({ clientX: 190, clientY: 113 }, bounds)).toBe(false);
    expect(inWheelArea({ clientX: 190, clientY: 326 }, bounds)).toBe(true);
    expect(inWheelArea({ clientX: 190, clientY: 327 }, bounds)).toBe(false);
    expect(
      inWheelArea(
        { clientX: 120, clientY: 200 },
        { left: 120, right: 120, top: 114, bottom: 326 }
      )
    ).toBe(false);
  });
});

describe("wheel interaction", () => {
  let teardown: (() => void) | undefined;

  afterEach(() => {
    vi.useRealTimers();
    teardown?.();
    teardown = undefined;
  });

  const conferences = [
    { label: "ACC" },
    { label: "Big 12" },
    { label: "Big Ten" },
    { label: "SEC" },
    { label: "Sun Belt" },
    { label: "WCC" }
  ];

  it("does not scroll when dragging outside the wheel area", () => {
    const env = setupDomHarness();
    teardown = env.cleanup;
    const select = env.createSelect(conferences, 3);
    const { dialog, list } = env.openByTap(select);

    // Start pointer far outside the wheel area (left=120..260, top=114..326)
    dialog.dispatchEvent(
      makeEvent("pointerdown", {
        target: dialog,
        isPrimary: true,
        button: 0,
        pointerId: 2,
        pointerType: "touch",
        clientX: 20,
        clientY: 600
      })
    );
    env.win.dispatchEvent(
      makeEvent("pointermove", {
        pointerId: 2,
        pointerType: "touch",
        clientX: 20,
        clientY: 480
      })
    );
    env.win.dispatchEvent(
      makeEvent("pointerup", {
        pointerId: 2,
        pointerType: "touch",
        clientX: 20,
        clientY: 480
      })
    );
    // Even if a mouse browser fires click after dragging outside, stay open
    dialog.dispatchEvent(
      makeEvent("click", {
        target: dialog,
        detail: 1
      })
    );

    expect(env.getDialog()).toBe(dialog);
    expect(list.getAttribute("aria-activedescendant")).toBe("wheel-option-3");
    expect(select.selectedIndex).toBe(3);
  });

  it("scrolls when dragging inside the wheel or its 20px horizontal cushion and commits when tapping outside", () => {
    const env = setupDomHarness();
    teardown = env.cleanup;
    const select = env.createSelect(conferences, 3);
    const events: string[] = [];
    select.addEventListener("input", () => events.push("input"));
    select.addEventListener("change", () => events.push("change"));

    const { dialog, list } = env.openByTap(select);
    const bounds = list.getBoundingClientRect();

    // Drag starting inside the 20px left horizontal cushion (bounds.left - 15)
    dialog.dispatchEvent(
      makeEvent("pointerdown", {
        target: dialog,
        isPrimary: true,
        button: 0,
        pointerId: 3,
        pointerType: "touch",
        clientX: bounds.left - 15,
        clientY: 220
      })
    );
    // Row height is 40px -> moving up 40px moves index 3 (SEC) -> 4 (Sun Belt)
    env.win.dispatchEvent(
      makeEvent("pointermove", {
        pointerId: 3,
        pointerType: "touch",
        clientX: bounds.left - 15,
        clientY: 180
      })
    );
    env.win.dispatchEvent(
      makeEvent("pointerup", {
        pointerId: 3,
        pointerType: "touch",
        clientX: bounds.left - 15,
        clientY: 180
      })
    );

    // Wheel stays open, centered on Sun Belt (index 4), not yet committed
    expect(env.getDialog()).toBe(dialog);
    expect(list.getAttribute("aria-activedescendant")).toBe("wheel-option-4");
    expect(select.selectedIndex).toBe(3);

    // Tap outside the wheel area -> commits Sun Belt and closes
    dialog.dispatchEvent(
      makeEvent("pointerdown", {
        target: dialog,
        isPrimary: true,
        button: 0,
        pointerId: 4,
        pointerType: "touch",
        clientX: 25,
        clientY: 700
      })
    );
    env.win.dispatchEvent(
      makeEvent("pointerup", {
        pointerId: 4,
        pointerType: "touch",
        clientX: 25,
        clientY: 700
      })
    );
    dialog.dispatchEvent(
      makeEvent("click", {
        target: dialog,
        detail: 1
      })
    );

    expect(env.getDialog()).toBeUndefined();
    expect(select.selectedIndex).toBe(4);
    expect(events).toEqual(["input", "change"]);
  });

  it("ignores the opening tap synthetic click before any dialog pointerdown", () => {
    const env = setupDomHarness();
    teardown = env.cleanup;
    const select = env.createSelect(conferences, 3);
    const { dialog, rows } = env.openByTap(select);

    dialog.dispatchEvent(
      makeEvent("click", {
        target: rows[3],
        detail: 1
      })
    );

    expect(env.getDialog()).toBe(dialog);
    expect(select.selectedIndex).toBe(3);
  });

  it("cancels without saving on Escape and dynasty-back", () => {
    const env = setupDomHarness();
    teardown = env.cleanup;
    const select = env.createSelect(conferences, 3);
    let changes = 0;
    select.addEventListener("change", () => {
      changes += 1;
    });

    // Escape discards changes
    const first = env.openByTap(select);
    first.dialog.dispatchEvent(makeEvent("keydown", { key: "ArrowDown" }));
    expect(first.list.getAttribute("aria-activedescendant")).toBe(
      "wheel-option-4"
    );
    first.dialog.dispatchEvent(makeEvent("keydown", { key: "Escape" }));
    expect(env.getDialog()).toBeUndefined();
    expect(select.selectedIndex).toBe(3);
    expect(changes).toBe(0);

    // dynasty-back discards changes
    const second = env.openByTap(select);
    second.dialog.dispatchEvent(makeEvent("keydown", { key: "ArrowDown" }));
    expect(second.list.getAttribute("aria-activedescendant")).toBe(
      "wheel-option-4"
    );
    const backEvent = makeEvent("dynasty-back");
    env.win.dispatchEvent(backEvent);
    expect(backEvent.defaultPrevented).toBe(true);
    expect(env.getDialog()).toBeUndefined();
    expect(select.selectedIndex).toBe(3);
    expect(changes).toBe(0);
  });

  it("preserves keyboard navigation, typeahead, and Enter/Space/Tab commit", () => {
    const env = setupDomHarness();
    teardown = env.cleanup;
    const select = env.createSelect(conferences, 0);

    // Arrow navigation + Enter
    const first = env.openByTap(select);
    first.dialog.dispatchEvent(makeEvent("keydown", { key: "ArrowDown" }));
    first.dialog.dispatchEvent(makeEvent("keydown", { key: "End" }));
    first.dialog.dispatchEvent(makeEvent("keydown", { key: "ArrowUp" }));
    first.dialog.dispatchEvent(makeEvent("keydown", { key: "Enter" }));
    expect(select.selectedIndex).toBe(4);

    // Home + typeahead + Space
    const second = env.openByTap(select);
    second.dialog.dispatchEvent(makeEvent("keydown", { key: "Home" }));
    second.dialog.dispatchEvent(
      makeEvent("keydown", { key: "s", timeStamp: 100 })
    );
    second.dialog.dispatchEvent(
      makeEvent("keydown", { key: "e", timeStamp: 150 })
    );
    second.dialog.dispatchEvent(makeEvent("keydown", { key: " " }));
    expect(select.selectedIndex).toBe(3);

    // ArrowUp + Tab
    const third = env.openByTap(select);
    third.dialog.dispatchEvent(makeEvent("keydown", { key: "ArrowUp" }));
    third.dialog.dispatchEvent(makeEvent("keydown", { key: "Tab" }));
    expect(select.selectedIndex).toBe(2);
  });

  it("steps on mouse wheel only when cursor is over the wheel area", () => {
    const env = setupDomHarness();
    teardown = env.cleanup;
    const select = env.createSelect(conferences, 3);
    const { dialog, list } = env.openByTap(select);

    // Mouse wheel outside wheel area -> prevented, but does not step
    const outsideWheel = makeEvent("wheel", {
      clientX: 10,
      clientY: 700,
      deltaY: 40,
      deltaMode: 0,
      timeStamp: 100
    });
    dialog.dispatchEvent(outsideWheel);
    expect(outsideWheel.defaultPrevented).toBe(true);
    expect(list.getAttribute("aria-activedescendant")).toBe("wheel-option-3");

    // Mouse wheel inside wheel area -> steps to index 4
    const insideWheel = makeEvent("wheel", {
      clientX: 180,
      clientY: 220,
      deltaY: 40,
      deltaMode: 0,
      timeStamp: 150
    });
    dialog.dispatchEvent(insideWheel);
    expect(insideWheel.defaultPrevented).toBe(true);
    expect(list.getAttribute("aria-activedescendant")).toBe("wheel-option-4");
  });

  it("preserves hold-and-slide on a closed select and option tap selection", () => {
    vi.useFakeTimers();
    const env = setupDomHarness();
    teardown = env.cleanup;
    const select = env.createSelect(
      [
        { label: "ACC" },
        { label: "Big 12", disabled: true },
        { label: "SEC" },
        { label: "Sun Belt" }
      ],
      0
    );

    // Hold on closed select, slide up to SEC (skipping disabled Big 12), release
    env.doc.dispatchEvent(
      makeEvent("pointerdown", {
        target: select,
        isPrimary: true,
        button: 0,
        pointerId: 10,
        pointerType: "touch",
        clientX: 160,
        clientY: 220
      })
    );
    vi.advanceTimersByTime(250);
    expect(env.getDialog()).toBeDefined();

    env.win.dispatchEvent(
      makeEvent("pointermove", {
        pointerId: 10,
        pointerType: "touch",
        clientX: 160,
        clientY: 140
      })
    );
    env.win.dispatchEvent(
      makeEvent("pointerup", {
        pointerId: 10,
        pointerType: "touch",
        clientX: 160,
        clientY: 140
      })
    );
    expect(env.getDialog()).toBeUndefined();
    expect(select.selectedIndex).toBe(2);

    // Open by tap: tapping disabled option stays open; tapping enabled commits
    const { dialog, rows } = env.openByTap(select);
    dialog.dispatchEvent(
      makeEvent("pointerdown", {
        target: rows[1],
        isPrimary: true,
        button: 0,
        pointerId: 11,
        pointerType: "touch",
        clientX: 160,
        clientY: 180
      })
    );
    env.win.dispatchEvent(
      makeEvent("pointerup", {
        pointerId: 11,
        pointerType: "touch",
        clientX: 160,
        clientY: 180
      })
    );
    dialog.dispatchEvent(
      makeEvent("click", {
        target: rows[1],
        detail: 1
      })
    );
    expect(env.getDialog()).toBe(dialog);
    expect(select.selectedIndex).toBe(2);

    dialog.dispatchEvent(
      makeEvent("pointerdown", {
        target: rows[3],
        isPrimary: true,
        button: 0,
        pointerId: 12,
        pointerType: "touch",
        clientX: 160,
        clientY: 260
      })
    );
    env.win.dispatchEvent(
      makeEvent("pointerup", {
        pointerId: 12,
        pointerType: "touch",
        clientX: 160,
        clientY: 260
      })
    );
    dialog.dispatchEvent(
      makeEvent("click", {
        target: rows[3],
        detail: 1
      })
    );
    expect(env.getDialog()).toBeUndefined();
    expect(select.selectedIndex).toBe(3);
  });
});
