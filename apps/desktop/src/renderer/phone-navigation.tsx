import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from "react";
import whatsNew from "../../../android/whats-new.txt?raw";
import type { RouteId } from "./preview-model.js";

const phone =
  typeof window === "undefined"
    ? undefined
    : window.matchMedia?.(
        "(max-width: 700px), (pointer: coarse) and (max-width: 1100px)"
      );
function subscribe(listener: () => void) {
  phone?.addEventListener("change", listener);
  return () => phone?.removeEventListener("change", listener);
}

export function usePhone() {
  return useSyncExternalStore(
    subscribe,
    () => phone?.matches ?? false,
    () => false
  );
}

export function PhoneFilters({
  children,
  label = "Filter and sort"
}: {
  children: ReactNode;
  label?: string;
}) {
  if (!usePhone()) return <>{children}</>;
  return (
    <details className="phone-filters">
      <summary>{label}</summary>
      {children}
    </details>
  );
}

// Android uses the same cancelable event. A handler consumes exactly one
// step by preventing the default, leaving the caller to handle the root.
function requestBack() {
  return !window.dispatchEvent(new Event("dynasty-back", { cancelable: true }));
}

export function usePhoneBack(
  route: RouteId,
  navigate: (route: RouteId) => void
) {
  const previous = useRef(route);
  const stack = useRef<RouteId[]>([]);
  const isPhone = usePhone();
  useLayoutEffect(() => {
    if (!isPhone) return;
    const history = stack.current;
    if (route === "week-dashboard") history.length = 0;
    else if (route !== previous.current) {
      const index = history.indexOf(route);
      if (index >= 0) history.splice(index);
      else history.push(previous.current);
    }
    previous.current = route;
    function back(event: Event) {
      const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (dialog) {
        event.preventDefault();
        if (dialog.dispatchEvent(new Event("cancel", { cancelable: true })))
          dialog.close();
        return;
      }
      const overlay = document.querySelector(
        '[role="dialog"],[role="alertdialog"]'
      );
      if (overlay) {
        event.preventDefault();
        const target = overlay.contains(document.activeElement)
          ? document.activeElement
          : overlay;
        target?.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true
          })
        );
        return;
      }
      // Rotation keeps the group form mounted across tabs. Back must never
      // click Cancel in a hidden tab or discard its unfinished draft.
      const detail =
        document.querySelector<HTMLButtonElement>(
          '[data-prospect-back], .rp-identity[aria-expanded="true"]:not([hidden] *)'
        ) ??
        document.querySelector<HTMLButtonElement>(
          '.rp-starter-toggle[aria-expanded="true"]'
        ) ??
        document.querySelector<HTMLButtonElement>(
          "[data-return-to-group], .rp-editor button[type=button]:not([hidden] *)"
        );
      if (detail) {
        event.preventDefault();
        detail.click();
        return;
      }
      const box = document.querySelector<HTMLButtonElement>(
        '.phone-stats[data-final="true"] [data-section="Box score"][aria-pressed="false"]'
      );
      if (box) {
        event.preventDefault();
        box.click();
        box.scrollIntoView({ block: "nearest" });
        return;
      }
      if (route === "week-dashboard") return;
      event.preventDefault();
      navigate(history.at(-1) ?? "week-dashboard");
    }
    window.addEventListener("dynasty-back", back);
    return () => window.removeEventListener("dynasty-back", back);
  }, [isPhone, route, navigate]);
}

const menuGroups = {
  Season: [
    ["week-dashboard", "Home"],
    ["schedule", "Schedule"],
    ["inbox-news", "Inbox"]
  ],
  Team: [
    ["my-team", "Roster"],
    ["rotation", "Rotation"],
    ["game-plan", "Game plan"],
    ["practice-development", "Practice"],
    ["schemes", "Playbook"],
    ["recruiting", "Recruiting"]
  ],
  Program: [
    ["program-overview", "Program"],
    ["finances-boosters", "Finances"]
  ],
  League: [
    ["league-overview", "League"],
    ["standings", "Standings"],
    ["rankings", "Rankings"],
    ["national-tournament", "Tournament"],
    ["scores", "Scores"],
    ["history", "History"]
  ]
} as const;

function openMenu(menu: HTMLDialogElement | null) {
  if (!menu || menu.open) return;
  menu.showModal();
  menu.scrollTop = 0;
}

function useBackSwipe(
  active: RouteId,
  dialog: React.RefObject<HTMLDialogElement | null>
) {
  useLayoutEffect(() => {
    let start: { touch: Touch; overlay: Element | null } | undefined;
    const modal = 'dialog[open], [role="dialog"], [role="alertdialog"]';
    function begin(event: TouchEvent) {
      start = undefined;
      const target = event.target;
      if (
        event.touches.length !== 1 ||
        !(target instanceof Element) ||
        target.closest(
          'input, textarea, select, [contenteditable], [role="slider"], .rp-minute-bar, .touch-court'
        )
      )
        return;

      // A table panned to later columns gets the entire return swipe,
      // even if it reaches its first column before the finger lifts.
      for (let el: Element | null = target; el; el = el.parentElement) {
        if (el.scrollLeft > 0) return;
      }
      const touch = event.touches[0];
      if (touch) start = { touch, overlay: document.querySelector(modal) };
    }
    function cancel() {
      start = undefined;
    }
    function finish(event: TouchEvent) {
      const gesture = start;
      cancel();
      if (!gesture) return;
      const { touch: from, overlay } = gesture;
      const to = event.changedTouches[0];
      if (!to || from.identifier !== to.identifier) return;
      const dx = to.clientX - from.clientX;
      const dy = Math.abs(to.clientY - from.clientY);
      if (dx < window.innerWidth / 2 || dx < 2 * dy) return;
      // A dialog that closed during the drag already used this gesture.
      if (document.querySelector(modal) !== overlay) return;
      if (!requestBack() && !overlay) openMenu(dialog.current);
    }
    // Passive touch events let the WebView scroll normally, even when
    // it cancels pointer events as soon as a pan begins.
    const controller = new AbortController();
    const options = { passive: true, signal: controller.signal };
    document.addEventListener("touchstart", begin, options);
    document.addEventListener("touchcancel", cancel, options);
    document.addEventListener("touchend", finish, options);
    return () => controller.abort();
  }, [active, dialog]);
}

export function PhoneNavigation({
  active,
  actions = [],
  onNavigate,
  mark,
  program,
  season
}: {
  active: RouteId;
  actions?: ReadonlyArray<{
    label: string;
    disabled?: boolean;
    onClick?: () => void;
  }>;
  onNavigate: (route: RouteId) => void;
  mark?: ReactNode;
  program: string;
  season: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const notes = useRef<HTMLDialogElement>(null);
  useBackSwipe(active, dialog);
  const host = window.CbbAndroid;
  const [version] = useState(() => host?.installedVersion());
  const home = active === "week-dashboard";
  function choose(action: () => void) {
    dialog.current?.close();
    action();
  }
  function link([route, label]: readonly [RouteId, string]) {
    return (
      <button
        type="button"
        key={route}
        aria-current={active === route ? "page" : undefined}
        onClick={() => choose(() => onNavigate(route))}
      >
        {label}
      </button>
    );
  }
  return (
    <header className="phone-header">
      {!home && (
        <button type="button" aria-label="Back" onClick={requestBack}>
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 12H4m7-7-7 7 7 7" />
          </svg>
        </button>
      )}
      {mark}
      {home ? (
        <strong>{program}</strong>
      ) : (
        <button
          type="button"
          aria-label="Home"
          onClick={() => onNavigate("week-dashboard")}
        >
          {program}
        </button>
      )}
      <span>{home ? season : null}</span>
      <button
        type="button"
        aria-label="Menu"
        aria-haspopup="dialog"
        onClick={() => openMenu(dialog.current)}
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
      </button>
      <dialog ref={dialog} aria-label="Dynasty menu">
        <div>
          <strong>{program}</strong>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        {home &&
          actions.map(({ label, disabled, onClick }) =>
            onClick && !disabled ? (
              <button type="button" key={label} onClick={() => choose(onClick)}>
                {label}
              </button>
            ) : null
          )}
        <nav aria-label="Phone navigation">
          {Object.entries(menuGroups).map(([title, routes]) => (
            <section key={title} aria-label={title}>
              <h2>{title}</h2>
              {routes.map(link)}
            </section>
          ))}
          {link(["settings", "Settings"])}
          {host && (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => choose(() => notes.current?.showModal())}
            >
              What’s new
            </button>
          )}
        </nav>
        {host && (
          <section aria-label="Save transfers">
            <button
              type="button"
              onClick={() => choose(() => host.exportSave())}
            >
              Export dynasty
            </button>
            <button
              type="button"
              onClick={() => choose(() => host.importSave())}
            >
              Import dynasty
            </button>
            {host.hasCopies() && (
              <button type="button" onClick={() => choose(() => host.copies())}>
                Saved copies
              </button>
            )}
            <button
              type="button"
              onClick={() => choose(() => host.newDynasty())}
            >
              New Division I dynasty
            </button>
          </section>
        )}
      </dialog>
      {host && (
        <dialog ref={notes} aria-label="What’s new" className="phone-notes">
          <div>
            <strong>What’s new</strong>
            <button type="button" onClick={() => notes.current?.close()}>
              Close
            </button>
          </div>
          <section aria-label="Recent changes">
            <h2>CBB Dynasty {version}</h2>
            {whatsNew
              .trim()
              .split(/\n\s*\n/)
              .map((change) => (
                <p key={change}>{change}</p>
              ))}
          </section>
        </dialog>
      )}
    </header>
  );
}
