import { useState } from "react";
import type { ProgramRosterView, WeekDashboard } from "@cbb/contracts";
import { CharacterAvatar } from "./identity-system.js";
import { RatingBadge } from "./data-grammar.js";
import { usePhone } from "./phone-navigation.js";
import { RosterProfile } from "./phone-player-profile.js";
import { PlayerDossierOverlay } from "./player-dossier-overlay.js";
import { PlayerScouting, Production } from "./player-profile-details.js";
import { rosterSeasonLine } from "./player-profile-data.js";
import type { PlayerSeasonStatisticsView } from "./player-season-statistics-view.js";
import { positionLabel } from "./rotation-plan.js";
import {
  columns,
  scoutingRows,
  sortScouts,
  type Column
} from "./program-scouting.js";

const groups = ["All", "Guards", "Wings", "Bigs"] as const;
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export function ScoutingRoster({
  roster,
  stats,
  schedule,
  summary = false,
  onRoster
}: {
  roster: ProgramRosterView;
  stats: PlayerSeasonStatisticsView | undefined;
  schedule: WeekDashboard | undefined;
  summary?: boolean;
  onRoster: () => void;
}) {
  const phone = usePhone();
  const [group, setGroup] = useState<(typeof groups)[number]>("All");
  const [sort, setSort] = useState<{ key: Column; ascending: boolean }>();
  const [selected, setSelected] = useState<{
    id: string;
    trigger: HTMLButtonElement;
  }>();
  const rows = scoutingRows(roster, stats);
  const player = rows.find((row) => row.p.id === selected?.id);
  const filtered = rows.filter((r) =>
    summary
      ? r.starter >= 0
      : group === "All" ||
        (group === "Guards"
          ? ["PG", "SG"].includes(r.pos)
          : group === "Wings"
            ? ["SG", "SF"].includes(r.pos)
            : ["PF", "C"].includes(r.pos))
  );
  const visible = sort
    ? sortScouts(filtered, sort.key, sort.ascending)
    : filtered;
  const team = roster.program;
  const colors = { primary: team.primaryColor, secondary: team.secondaryColor };
  const close = () => setSelected(undefined);
  const line = player && rosterSeasonLine(roster, player.p.id, stats);
  const fields = summary ? columns.slice(0, 2) : columns;
  return (
    <section className="scout-roster">
      {summary ? (
        <div className="scout-section-title">
          <h2>Projected starters</h2>
          <button type="button" onClick={onRoster}>
            Full roster →
          </button>
        </div>
      ) : (
        <div className="scout-controls">
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={group === g}
              onClick={() => setGroup(g)}
            >
              {g}
            </button>
          ))}
        </div>
      )}
      <div className="scout-scroll">
        <table aria-label={summary ? "Projected starters" : "Scouting roster"}>
          <thead>
            <tr>
              <th scope="col">
                {sort ? (
                  <button type="button" onClick={() => setSort(undefined)}>
                    Show lineup
                  </button>
                ) : (
                  "Player"
                )}
              </th>
              {fields.map((key) => (
                <th
                  key={key}
                  scope="col"
                  aria-sort={
                    sort?.key === key
                      ? sort.ascending
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  {summary ? (
                    key
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setSort({
                          key,
                          ascending: sort?.key === key && !sort.ascending
                        })
                      }
                    >
                      {key}
                      {sort?.key === key && (sort.ascending ? " ↑" : " ↓")}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ p, pos, year, name, height, role, ...values }) => (
              <tr key={p.id} data-player-id={p.id}>
                <td>
                  <button
                    type="button"
                    className="scout-player"
                    onClick={(e) =>
                      setSelected({ id: p.id, trigger: e.currentTarget })
                    }
                  >
                    <CharacterAvatar
                      name={name}
                      identityKey={p.id}
                      colors={colors}
                      size="row"
                      badge={p.jerseyNumber}
                      baseline={false}
                    />
                    <span>
                      <strong>{name}</strong>
                      <small>
                        {pos} · {year} · {height}
                        {!summary && " · " + role}
                        {p.availability === "limited" && " · Limited"}
                      </small>
                    </span>
                  </button>
                </td>
                {fields.map((key) => (
                  <td key={key}>
                    {key === "OVR" ? (
                      <RatingBadge value={p.overall} />
                    ) : (
                      (values[key]?.toFixed(1) ?? "—")
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && <p>No players in this group.</p>}
      {!summary && (
        <p>Player averages include games with saved box scores only.</p>
      )}
      {player &&
        (phone ? (
          <RosterProfile
            playerId={player.p.id}
            roster={roster}
            dashboard={schedule}
            statistics={stats}
            onClose={close}
            bio={{
              number: player.p.jerseyNumber,
              year: title(player.p.classYear),
              height: player.height,
              weight: player.p.weightPounds,
              role: player.role,
              minutes: player.minutes,
              status: title(player.p.availability),
              eligibility: title(player.p.eligibility),
              positions: [
                player.p.primaryPosition,
                ...player.p.secondaryPositions
              ]
                .map((pos) => positionLabel[pos])
                .join(" / "),
              overall: player.OVR
            }}
          />
        ) : (
          <PlayerDossierOverlay
            dialogId="scouted-player"
            identity={{
              badge: player.p.jerseyNumber,
              colors,
              classYear: title(player.p.classYear),
              identityKey: player.p.id,
              name: player.name,
              overall: player.OVR,
              position: player.pos,
              status: [
                team.shortName,
                player.height,
                player.p.weightPounds + " lb",
                player.role,
                player.minutes + " min",
                title(player.p.availability)
              ].join(" · ")
            }}
            onClose={close}
            returnFocusTo={selected?.trigger}
          >
            {line && <Production row={line} />}
            <PlayerScouting roster={roster} playerId={player.p.id} />
          </PlayerDossierOverlay>
        ))}
    </section>
  );
}
