import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject
} from "react";

export type CommandStatusState =
  "neutral" | "pending" | "saved" | "warning" | "error";

export type RouteStateKind =
  "loading" | "empty" | "error" | "unavailable" | "action-required";

const commandLabels: Record<CommandStatusState, string> = {
  neutral: "Status",
  pending: "Saving",
  saved: "Saved",
  warning: "Review required",
  error: "Action not completed"
};

const commandMarks: Record<CommandStatusState, string> = {
  neutral: "·",
  pending: "···",
  saved: "✓",
  warning: "!",
  error: "!"
};

const routeMarks: Record<RouteStateKind, string> = {
  loading: "···",
  empty: "—",
  error: "!",
  unavailable: "LOCK",
  "action-required": "!"
};

export function CommandStatus({
  className,
  label,
  message,
  state = "neutral"
}: {
  className?: string | undefined;
  label?: string | undefined;
  message: string;
  state?: CommandStatusState | undefined;
}): React.JSX.Element {
  const isError = state === "error";
  return (
    <div
      aria-atomic="true"
      aria-busy={state === "pending"}
      aria-live={isError ? "assertive" : "polite"}
      className={["command-status", `command-status--${state}`, className]
        .filter(Boolean)
        .join(" ")}
      data-command-state={state}
      role={isError ? "alert" : "status"}
    >
      <span aria-hidden="true" className="command-status__mark">
        {commandMarks[state]}
      </span>
      <span className="command-status__copy">
        <strong>{label ?? commandLabels[state]}</strong>
        <span>{message}</span>
      </span>
    </div>
  );
}

export function RouteState({
  actions,
  className,
  kicker,
  message,
  state,
  title
}: {
  actions?: ReactNode | undefined;
  className?: string | undefined;
  kicker: string;
  message: string;
  state: RouteStateKind;
  title: string;
}): React.JSX.Element {
  const generatedId = useId();
  const titleId = `route-state-${generatedId.replaceAll(":", "")}`;
  const isError = state === "error";
  return (
    <section
      aria-busy={state === "loading"}
      aria-labelledby={titleId}
      aria-live={isError ? "assertive" : "polite"}
      className={["route-state", `route-state--${state}`, className]
        .filter(Boolean)
        .join(" ")}
      data-route-state={state}
      role={isError ? "alert" : "status"}
    >
      <span aria-hidden="true" className="route-state__mark">
        {routeMarks[state]}
      </span>
      <div className="route-state__copy">
        <span className="section-kicker">{kicker}</span>
        <h2 id={titleId}>{title}</h2>
        <p>{message}</p>
      </div>
      {actions === undefined ? null : (
        <div className="route-state__actions">{actions}</div>
      )}
    </section>
  );
}

export function CommandConfirmationDialog({
  busy = false,
  cancelButtonRef,
  cancelLabel = "Keep current state",
  kicker = "Confirm irreversible change",
  confirmLabel,
  description,
  onCancel,
  onDismiss,
  onConfirm,
  returnFocusRef,
  subject,
  title
}: {
  busy?: boolean | undefined;
  cancelButtonRef?: RefObject<HTMLButtonElement | null> | undefined;
  cancelLabel?: string | undefined;
  kicker?: string | undefined;
  confirmLabel: string;
  description: string;
  onCancel: () => void;
  onDismiss?: () => void;
  onConfirm: () => void;
  returnFocusRef?: RefObject<HTMLElement | null> | undefined;
  subject: string;
  title: string;
}): React.JSX.Element {
  const generatedId = useId();
  const titleId = `command-confirmation-title-${generatedId.replaceAll(":", "")}`;
  const descriptionId = `command-confirmation-description-${generatedId.replaceAll(":", "")}`;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const internalCancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previousFocus =
      returnFocusRef?.current ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined);
    const cancelButton = cancelButtonRef?.current ?? internalCancelRef.current;
    cancelButton?.focus({ preventScroll: true });

    function handleKeyDown(event: globalThis.KeyboardEvent): void {
      const dialog = dialogRef.current;
      if (dialog === null) return;
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        (onDismiss ?? onCancel)();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [busy, cancelButtonRef, onCancel, onDismiss, returnFocusRef]);

  return (
    <div className="command-confirmation-layer">
      <div
        aria-busy={busy}
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="command-confirmation"
        data-command-confirmation={subject}
        ref={dialogRef}
        role="alertdialog"
        tabIndex={-1}
      >
        <span aria-hidden="true" className="command-confirmation__mark">
          !
        </span>
        <div className="command-confirmation__copy">
          <span className="section-kicker">{kicker}</span>
          <h2 id={titleId}>{title}</h2>
          <p id={descriptionId}>{description}</p>
        </div>
        <div className="command-confirmation__actions">
          <button
            className="button button--secondary"
            disabled={busy}
            onClick={onCancel}
            ref={(element) => {
              internalCancelRef.current = element;
              if (cancelButtonRef !== undefined) {
                cancelButtonRef.current = element;
              }
            }}
            type="button"
          >
            {cancelLabel}
          </button>
          <button
            className="button command-confirmation__confirm"
            disabled={busy}
            onClick={onConfirm}
            type="button"
          >
            {busy ? "Committing…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
