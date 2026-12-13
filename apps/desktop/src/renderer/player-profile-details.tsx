import {
  CONTRACT_VERSION,
  type DevelopmentPlayerView,
  type ProgramRosterView
} from "@cbb/contracts";
import { useEffect, useState } from "react";
import { RatingBadge, RatingBar } from "./data-grammar.js";
import { rosterDevelopment, seasonEfficiency } from "./player-profile-data.js";
import type { PlayerSeasonStatisticsRow } from "./player-season-statistics-view.js";
import { createRendererRequestId } from "./request-id.js";
import { positionLabel } from "./rotation-plan.js";
import { ROTATION_POSITION_ORDER } from "./rotation-projection.js";
import "./player-profile-details.css";

export function Production({ row }: { row: PlayerSeasonStatisticsRow }) {
  const efficiency = seasonEfficiency(row);
  const lines = [
    ["Points", row.points],
    ["Rebounds", row.rebounds],
    ["Assists", row.assists],
    ["Steals", row.steals],
    ["Blocks", row.blocks],
    ["Turnovers", row.turnovers],
    ["Minutes", row.minutes]
  ] as const;
  return (
    <details className="player-facts">
      <summary>
        Season totals &amp; efficiency <span>{row.games} GP</span>
      </summary>
      <table aria-label="Season production">
        <thead>
          <tr>
            <th scope="col">Stat</th>
            <th scope="col">Per game</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {lines.map(([label, total]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{(total / row.games).toFixed(1)}</td>
              <td>{Number(total.toFixed(1))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Efficiency</h3>
      <dl>
        <div>
          <dt>True shooting</dt>
          <dd>{efficiency.trueShooting}</dd>
        </div>
        <div>
          <dt>Effective FG</dt>
          <dd>{efficiency.effectiveFieldGoal}</dd>
        </div>
        <div>
          <dt>Assists per turnover</dt>
          <dd>{efficiency.assistTurnover}</dd>
        </div>
      </dl>
    </details>
  );
}

function words(text: string) {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase())
    .replace("Iq", "IQ")
    .replace("Three And D", "3-and-D");
}

const score = (value: number) => Math.round(value / 10) + "%";
export function Training({ player }: { player: DevelopmentPlayerView }) {
  const plan = player.trainingPlan;
  const focus = [plan.skillFocus, plan.tendencyFocus].flatMap((key) =>
    key ? [words(key)] : []
  );
  const skills = Object.entries(player.attributes).toSorted(
    (a, b) => b[1] - a[1]
  );
  return (
    <>
      <details>
        <summary>
          Skill ratings <span>{words(player.archetype)}</span>
        </summary>
        {skills.map(([key, value]) => (
          <RatingBar key={key} label={words(key)} value={value} />
        ))}
      </details>
      <details>
        <summary>
          Development <span>{player.potentialRange.join("–")} potential</span>
        </summary>
        <dl>
          <div>
            <dt>Playing style</dt>
            <dd>{words(player.archetype)}</dd>
          </div>
          <div>
            <dt>Personality</dt>
            <dd>{words(player.personalityArchetype)}</dd>
          </div>
          <div>
            <dt>Potential</dt>
            <dd>
              <RatingBadge
                label="OVR"
                value={player.potentialRange.join("–")}
              />
            </dd>
          </div>
          <div>
            <dt>Confidence</dt>
            <dd>{score(player.potentialConfidence)}</dd>
          </div>
          <div>
            <dt>Training focus</dt>
            <dd>{focus.join(" · ") || "No focus set"}</dd>
          </div>
          <div>
            <dt>Intensity</dt>
            <dd>{score(plan.intensity)}</dd>
          </div>
          <div>
            <dt>Morale</dt>
            <dd>{score(player.morale)}</dd>
          </div>
          <div>
            <dt>Coach trust</dt>
            <dd>{score(player.coachTrust)}</dd>
          </div>
          <div>
            <dt>Role satisfaction</dt>
            <dd>{score(player.roleSatisfaction)}</dd>
          </div>
          <div>
            <dt>Transfer risk</dt>
            <dd>{score(player.portalRisk)}</dd>
          </div>
        </dl>
      </details>
    </>
  );
}

export function PlayerScouting({
  roster,
  playerId
}: {
  roster: ProgramRosterView;
  playerId: string;
}) {
  const player = roster.players.find((p) => p.id === playerId);
  const assignment = roster.assignments.find((a) => a.playerId === playerId);
  const [plan, setPlan] = useState<DevelopmentPlayerView | "empty" | "error">();
  useEffect(() => {
    if (roster.scouting) return;
    const api = window.cbb;
    if (!api?.loadDevelopment) {
      setPlan("error");
      return;
    }
    let stopped = false;
    setPlan(undefined);
    void api
      .loadDevelopment({
        contractVersion: CONTRACT_VERSION,
        requestId: createRendererRequestId("profile", "development")
      })
      .then((result) => {
        if (!stopped)
          setPlan(
            rosterDevelopment(roster, playerId, result.development) ?? "error"
          );
      })
      .catch((error: unknown) => {
        if (!stopped)
          setPlan(
            error &&
              typeof error === "object" &&
              "code" in error &&
              error.code === "not-found"
              ? "empty"
              : "error"
          );
      });
    return () => {
      stopped = true;
    };
  }, [playerId, roster]);
  if (!player) return null;
  const conditioning = [
    ["Stamina", player.stamina],
    ["Fatigue", player.fatigue],
    ["Workload", player.workload]
  ] as const;
  return (
    <section className="player-facts">
      {player.positionOveralls && (
        <>
          <h3>Position ratings</h3>
          <div className="player-positions">
            {ROTATION_POSITION_ORDER.map((pos, i) => {
              const minutes = assignment?.positionMinutes.find(
                (m) => m.position === pos
              )?.minutes;
              return (
                <div key={pos}>
                  <RatingBadge
                    label={positionLabel[pos]}
                    value={player.positionOveralls![i]!}
                  />
                  {minutes ? <span>{minutes} min</span> : null}
                </div>
              );
            })}
          </div>
        </>
      )}
      {conditioning.some(([, value]) => value !== undefined) && (
        <details>
          <summary>
            Conditioning{" "}
            {player.fatigue !== undefined && (
              <span>{player.fatigue}% fatigue</span>
            )}
          </summary>
          <dl>
            {conditioning.map(
              ([label, value]) =>
                value !== undefined && (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {value}
                      {label === "Stamina" ? " / 100" : "%"}
                    </dd>
                  </div>
                )
            )}
          </dl>
        </details>
      )}
      {roster.scouting ? (
        player.skills && (
          <details open>
            <summary>Skill ratings</summary>
            {Object.entries(player.skills)
              .toSorted((a, b) => b[1] - a[1])
              .map(([key, value]) => (
                <RatingBar key={key} label={words(key)} value={value} />
              ))}
          </details>
        )
      ) : plan === "empty" ? (
        <p>Set up development in Practice to see training and skill ratings.</p>
      ) : plan === "error" ? (
        <p role="status">
          Couldn’t load development. Reopen this profile to retry.
        </p>
      ) : plan ? (
        <Training player={plan} />
      ) : (
        <p role="status">Loading development…</p>
      )}
    </section>
  );
}
