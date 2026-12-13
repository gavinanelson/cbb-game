import type {
  RecruitingBoardView as Board,
  RecruitingProspectView as Prospect
} from "@cbb/contracts";
import { money, owner } from "./recruiting-dossier.js";
import { signed, targetReminder } from "./recruiting-week.js";

export const priorities = {
  "must-have": "Must have",
  priority: "Priority",
  backup: "Backup",
  watch: "Watch"
};

const compact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});
export const shortMoney = (cents: number) => compact.format(cents / 100);

export function hasActivity(p: Prospect) {
  return !!(
    p.totalAttention ||
    p.scouted ||
    p.pitch ||
    p.offer ||
    p.hasOffer ||
    p.scheduledVisits.length ||
    p.completedVisits.length
  );
}

function Slot({
  label,
  value,
  detail,
  due
}: {
  label: string;
  value?: string | undefined;
  detail?: string | undefined;
  due?: boolean;
}) {
  return (
    <span
      className={due ? "is-due" : value ? "is-done" : undefined}
      title={detail}
    >
      <span aria-hidden="true">{due ? "!" : value ? "✓" : "–"}</span>
      <span aria-label={detail}>{value ?? label}</span>
    </span>
  );
}

export function ActionSlots({ p, board }: { p: Prospect; board: Board }) {
  const { pitch, offer, completedVisits } = p;
  const visit =
    p.onBoard &&
    !signed(p) &&
    (p.signingWeek === undefined || board.week < p.signingWeek)
      ? p.scheduledVisits[0]
      : undefined;
  const due = !!visit && visit.week <= board.week;
  const visited = completedVisits.length > 0;
  const visitText = due
    ? "Visit due"
    : visit
      ? "Visit W" + visit.week
      : visited
        ? "Visited"
        : undefined;
  const terms = offer?.guaranteedSeason
    ? "Guaranteed"
    : offer?.pending
      ? "Offered"
      : p.committedTo?.id === board.program.id
        ? "Agreed"
        : "Prior offer";
  return (
    <span className="rc-slots">
      <Slot
        label="Scout"
        value={p.scouted ? "Scout" : undefined}
        detail={p.scouted ? "Scouted" : "Not scouted"}
      />
      <Slot
        label="Pitch"
        value={
          pitch &&
          (pitch.week === board.week ? "Pitched" : "Pitch W" + pitch.week)
        }
        detail={
          pitch
            ? (pitch.week === board.week
                ? "Pitched this week"
                : "Pitched W" + pitch.week) +
              " · " +
              pitch.points +
              " pts"
            : "No pitch"
        }
      />
      <Slot
        label="Visit"
        due={due}
        value={visitText}
        detail={
          [visitText, visit && visited && "Visited previously"]
            .filter(Boolean)
            .join(" · ") || "No visit"
        }
      />
      <Slot
        label="Offer"
        value={
          offer
            ? terms === "Prior offer"
              ? "Prior"
              : shortMoney(offer.annualCents)
            : p.hasOffer
              ? "Offered"
              : undefined
        }
        detail={
          offer
            ? terms + " " + money(offer.annualCents)
            : p.hasOffer
              ? "Offered"
              : "No offer"
        }
      />
    </span>
  );
}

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
  desktopDeadline: number;
}) {
  const closed = signed(p) || board.week >= desktopDeadline;
  const reminder = targetReminder(p, board, spots);
  const status = owner(p, board) ?? (closed ? "Closed" : p.commitmentStatus);
  if (!p.onBoard && !hasActivity(p))
    return (
      <>
        {status}
        <small>
          {p.committedTo ? p.commitmentStatus : "Signs W" + desktopDeadline}
        </small>
      </>
    );
  return (
    <span className="rc-activity">
      <span className="rc-activity-heading">
        <b>
          {p.onBoard
            ? (classList ? "Target · " : "") + priorities[p.priority]
            : "Off board"}
        </b>
        <span>{p.attentionThisWeek} pts this week</span>
      </span>
      <ActionSlots p={p} board={board} />
      <small>
        {p.committedTo
          ? p.commitmentStatus + " · " + status
          : closed
            ? status
            : "Signs W" + desktopDeadline}
        {reminder && " · " + reminder}
      </small>
    </span>
  );
}
