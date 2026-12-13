import type { ReactNode } from "react";

// The season and scope should stay legible without displacing the table or form.
export function SeasonContext({
  label,
  children
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <header className="season-context" aria-label={label}>
      {children}
    </header>
  );
}
