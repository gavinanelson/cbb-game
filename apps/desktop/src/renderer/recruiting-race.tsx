import type {
  RecruitingProspectView as Prospect,
  RecruitingBoardView as Board,
  RecruitingBoardQuery
} from "@cbb/contracts";
import { signed } from "./recruiting-week.js";

// Interest, offer eligibility and the signed decision are separate facts.
// A weekly score is not a probability or a record of the deciding factor.
export function raceRead(p: Prospect, b: Board) {
  const school = p.committedTo;
  const ours = school?.id === b.program.id;
  const rival = p.topSchools.find((s) => s.programId !== b.program.id);
  const gap = rival ? p.interestScore - rival.score : 0;
  const margin = Math.abs(gap).toLocaleString("en-US");
  const standing = !rival
    ? "No other schools listed."
    : gap === 0
      ? "Level with " + rival.programName + " on interest."
      : gap > 0
        ? "You lead " + rival.programName + " by " + margin + "."
        : rival.programName + " leads you by " + margin + ".";
  const left = p.signingWeek === undefined ? undefined : p.signingWeek - b.week;
  const final = signed(p);
  const title = final
    ? ours
      ? "Joining your class"
      : school
        ? "Signed with " + school.shortName
        : "Signing complete"
    : left !== undefined && left <= 0
      ? "Signing window closed"
      : left === 1
        ? "Final week to recruit"
        : left
          ? left + " weeks to signing"
          : "Recruiting race";
  let detail = standing;
  if (final) {
    const winner = p.topSchools.find((s) => s.programId === school?.id);
    const difference = winner ? winner.score - p.interestScore : 0;
    if (ours)
      detail = p.offer
        ? "Offered " +
          p.offer.low +
          "–" +
          p.offer.high +
          " minutes per game. Plan for that role next season."
        : "Look for this player on next season’s roster.";
    else if (!p.offer)
      detail =
        "No offer from your program is on file. Interest alone can’t secure a signing.";
    else if (p.offer.annualCents < p.minimumCents)
      detail = "Your offer fell below the signing minimum.";
    else if (winner && difference > 0)
      detail =
        winner.programName +
        " ranks " +
        difference.toLocaleString("en-US") +
        " points ahead on interest.";
    else
      detail =
        "A points lead can’t guarantee a flip. Offers, roster openings and existing commitments also count.";
  } else if (school && !ours) {
    detail =
      standing +
      " " +
      school.shortName +
      " holds the verbal. A lead alone may not flip it.";
  } else if (ours) detail = standing + " Your verbal can still change.";
  else if (!p.offer && p.onBoard && left !== undefined && left > 0)
    detail += " You still need an offer.";
  return {
    title,
    detail,
    alternatives:
      !ours &&
      (!!school ||
        final ||
        (left !== undefined && left <= 0) ||
        (p.onBoard && p.standing > 1))
  };
}

export function alternativesFor(p: Prospect): RecruitingBoardQuery {
  return {
    desk: "board",
    position: p.position,
    race: "untargeted",
    sort: "interest"
  };
}

export function RecruitingRace({
  p,
  b,
  busy,
  find
}: {
  p: Prospect;
  b: Board;
  busy: boolean;
  find: () => void;
}) {
  const read = raceRead(p, b);
  return (
    <div className="rc-race-read">
      <strong>{read.title}</strong>
      <p>{read.detail}</p>
      {read.alternatives && b.weekPlan?.open !== false && (
        <button type="button" disabled={busy} onClick={find}>
          Find other {p.position} prospects ›
        </button>
      )}
    </div>
  );
}
