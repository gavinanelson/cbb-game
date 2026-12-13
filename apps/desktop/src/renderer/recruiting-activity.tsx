import type {
  RecruitingBoardView as Board,
  RecruitingProspectView as Prospect
} from "@cbb/contracts";
import { money, owner } from "./recruiting-dossier.js";
import { signed, targetReminder } from "./recruiting-week.js";

const priorities = {
  "must-have": "Must have",
  priority: "Priority",
  backup: "Backup",
  watch: "Watch"
};

export function RecruitingActivity({
  p,
  board,
  spots,
  classList,
  desktopDeadline
}: {
  p: Prospect;
  board: Board;
  spots: number | undefined;
  classList: boolean;
  desktopDeadline?: number;
}) {
  const deadline = p.signingWeek ?? desktopDeadline;
  const closed =
    signed(p) || (deadline !== undefined && board.week >= deadline);
  const reminder = targetReminder(p, board, spots);
  const result = p.committedTo
    ? p.commitmentStatus + " · " + owner(p, board)
    : closed
      ? "Closed"
      : undefined;
  const { offer, pitch, scheduledVisits, completedVisits } = p;
  const actions: string[] = [];
  if (p.scouted) actions.push("Scouted");
  if (pitch)
    actions.push(
      pitch.week === board.week ? "Pitched this week" : "Pitched W" + pitch.week
    );
  if (offer) {
    const label = offer.guaranteedSeason
      ? "Guaranteed"
      : offer.pending
        ? "Offered"
        : p.committedTo?.id === board.program.id
          ? "Agreed"
          : "Prior offer";
    actions.push(label + " " + money(offer.annualCents));
  } else if (p.hasOffer) actions.push("Offered");
  if (completedVisits.length)
    actions.push(
      completedVisits.length === 1
        ? "Visited"
        : completedVisits.length + " visits completed"
    );
  if (!closed && p.onBoard)
    for (const visit of scheduledVisits)
      if (visit.week > board.week) actions.push("Visit W" + visit.week);
  if (!actions.length && p.totalAttention > 0)
    actions.push(p.totalAttention + " pts total");

  const worked =
    actions.length > 0 || p.attentionThisWeek > 0 || reminder === "Visit due";
  if (!p.onBoard && !worked) {
    if (desktopDeadline === undefined)
      return result ? <small>{result}</small> : null;
    return (
      <>
        {owner(p, board) ?? (closed ? "Closed" : p.commitmentStatus)}
        <small>
          {p.committedTo ? p.commitmentStatus : "Signs W" + deadline}
        </small>
      </>
    );
  }
  const status = p.onBoard
    ? (classList ? "Target · " : "") + priorities[p.priority]
    : "Off board";

  return (
    <span className="rc-activity">
      <span className="rc-activity-heading">
        <span>
          <b>{status}</b>
          {!result && deadline !== undefined && " · Signs W" + deadline}
        </span>
        <span className={p.attentionThisWeek ? "rc-spent" : undefined}>
          {worked ? p.attentionThisWeek + " pts this week" : "No actions yet"}
        </span>
      </span>
      {actions.length > 0 && (
        <span className="rc-actions">
          {actions.map((action, i) => (
            <span key={i}>{action}</span>
          ))}
        </span>
      )}
      {result && <span>{result}</span>}
      {reminder && <b className="rc-due">{reminder}</b>}
    </span>
  );
}
