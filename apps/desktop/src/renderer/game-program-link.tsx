import type { ReactNode } from "react";
import "./game-program-link.css";

export function GameProgramLink({
  className,
  name,
  programId,
  onScout,
  children
}: {
  className: string;
  name: string;
  programId: string;
  onScout: ((id: string) => void) | undefined;
  children: ReactNode;
}) {
  if (!onScout) return <span className={className}>{children}</span>;
  return (
    <button
      type="button"
      className={className + " game-program-link"}
      data-program-id={programId}
      aria-label={`Open ${name} program`}
      onClick={() => onScout(programId)}
    >
      {children}
    </button>
  );
}
