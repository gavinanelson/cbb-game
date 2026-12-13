import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

import { PlayerIdentity, type PlayerIdentityProps } from "./identity-system.js";

export interface PlayerDossierOverlayProps {
  children: ReactNode;
  description?: string | undefined;
  dialogId: string;
  identity: PlayerIdentityProps;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null | undefined;
}

function focusableElements(container: HTMLElement): HTMLElement[] {
  return [
    ...container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ].filter(
    (element) =>
      element.getAttribute("aria-hidden") !== "true" &&
      element.offsetParent !== null
  );
}

/**
 * Shared player-detail shell for every roster and league ledger.
 *
 * The calling surface owns the facts shown inside the dossier; this component
 * owns the interaction contract: one familiar overlay, Escape/backdrop close,
 * trapped keyboard focus, and focus restoration to the row that opened it.
 */
export function PlayerDossierOverlay({
  children,
  description = "Player details. Press Escape to close.",
  dialogId,
  identity,
  onClose,
  returnFocusTo
}: PlayerDossierOverlayProps): React.JSX.Element {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const descriptionId = `${dialogId}-description`;
  const titleId = `${dialogId}-title`;

  useEffect(() => {
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      if (returnFocusTo?.isConnected === true) {
        returnFocusTo.focus({ preventScroll: true });
      }
    };
  }, [returnFocusTo]);

  function handleDialogKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      // Escape belongs to the modal while it is open. Letting it reach the
      // application shell can also trigger route-level dismissal/navigation,
      // unmounting the row before this dossier can restore focus to it.
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = focusableElements(event.currentTarget);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (first === undefined || last === undefined) return;

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="player-dossier-backdrop"
      data-player-dossier="open"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="player-drawer"
        id={dialogId}
        onKeyDown={handleDialogKeyDown}
        role="dialog"
      >
        <p className="sr-only" id={descriptionId}>
          {description}
        </p>
        <header
          className="player-drawer__header"
          style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
        >
          <button
            aria-label="Close player details"
            className="icon-button drawer-close"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            ×
          </button>
          <h2 className="sr-only" id={titleId}>
            {identity.name}
          </h2>
          <PlayerIdentity {...identity} variant="profile" />
        </header>
        {children}
        <button
          className="text-button player-drawer__profile-action"
          onClick={onClose}
          type="button"
        >
          Close profile
        </button>
      </aside>
    </div>
  );
}
