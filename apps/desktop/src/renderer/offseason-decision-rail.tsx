import "./offseason-decision-rail.css";

export interface OffseasonDecisionRailProps {
  currentLabel: string;
  onReturn?: (() => void) | undefined;
  season?: number | undefined;
  status: string;
  subject: string;
}

export function OffseasonDecisionRail({
  currentLabel,
  onReturn,
  season,
  status,
  subject
}: OffseasonDecisionRailProps): React.JSX.Element | null {
  if (onReturn === undefined || season === undefined) {
    return null;
  }

  return (
    <section
      aria-label={`${season} offseason decision route`}
      className="offseason-decision-rail"
      data-offseason-return="available"
    >
      <ol>
        <li data-step-state="complete">
          <span>01</span>
          <div>
            <strong>{season} review</strong>
            <small>Postseason authorities retained</small>
          </div>
        </li>
        <li aria-current="step" data-step-state="current">
          <span>02</span>
          <div>
            <strong>{currentLabel}</strong>
            <small>
              {subject} · {status}
            </small>
          </div>
        </li>
        <li data-step-state="upcoming">
          <span>03</span>
          <div>
            <strong>{season + 1} season commit</strong>
            <small>Available from the retained review</small>
          </div>
        </li>
      </ol>
      <button
        className="offseason-decision-rail__return"
        onClick={onReturn}
        type="button"
      >
        <span>
          <small>Return without inventing a result</small>
          <strong>Back to offseason review</strong>
        </span>
        <b aria-hidden="true">←</b>
      </button>
    </section>
  );
}
