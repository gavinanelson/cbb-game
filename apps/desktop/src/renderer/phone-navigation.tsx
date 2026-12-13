import { useRef, useSyncExternalStore, type ReactNode } from "react";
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

const destinations = [
  ["week-dashboard", "Home"],
  ["schedule", "Schedule"],
  ["my-team", "Team"],
  ["rotation", "Rotation"],
  ["game-plan", "Game plan"],
  ["practice-development", "Practice"],
  ["recruiting", "Recruiting"],
  ["program-overview", "Program"],
  ["league-overview", "League"],
  ["scores", "Scores"],
  ["inbox-news", "Inbox"],
  ["history", "History"],
  ["settings", "Settings"]
] as const;

export function PhoneNavigation({
  active,
  actions = [],
  onNavigate,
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
  program: string;
  season: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const host = window.CbbAndroid;
  const home = active === "week-dashboard";
  function choose(action: () => void) {
    dialog.current?.close();
    action();
  }
  return (
    <header className="phone-header">
      <button
        type="button"
        aria-label="Menu"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 6h18M3 12h18M3 18h12" />
        </svg>
      </button>
      <button
        type="button"
        aria-label="Home"
        onClick={() => onNavigate("week-dashboard")}
      >
        {program}
      </button>
      <button
        type="button"
        aria-label={home ? "Schedule" : "Return home"}
        onClick={() => onNavigate(home ? "schedule" : "week-dashboard")}
      >
        {home ? season : "Home"}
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
          {destinations.map(([route, label]) => (
            <button
              type="button"
              key={route}
              aria-current={active === route ? "page" : undefined}
              onClick={() => choose(() => onNavigate(route))}
            >
              {label}
            </button>
          ))}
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
          </section>
        )}
      </dialog>
    </header>
  );
}
