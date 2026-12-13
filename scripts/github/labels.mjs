import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { GITHUB_REPOSITORY: repo, GITHUB_EVENT_PATH: event } = process.env;
const { number, additions, deletions } = JSON.parse(
  readFileSync(event)
).pull_request;
const api = (...args) =>
  execFileSync("gh", ["api", ...args], { encoding: "utf8" });
const files = JSON.parse(
  api(
    "--paginate",
    "--slurp",
    `repos/${repo}/pulls/${number}/files?per_page=100`
  )
)
  .flat()
  .flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
const surfaces = {
  ui: /^apps\/desktop\/(src\/renderer|assets|public)\//,
  desktop: /^apps\/desktop\//,
  simulation: /^crates\/|^Cargo\./,
  data: /^packages\/(data-packs|test-fixtures)\//,
  shared: /^packages\/contracts\/|^apps\/desktop\/src\/shared\//,
  verification: /^(quality|tools)\//,
  docs: /^docs\/|\.md$/,
  infra: /^(\.github|scripts)\/|^package(-lock)?\.json$/
};
const changes = additions + deletions;
const labels = [changes < 100 ? "size:S" : changes < 500 ? "size:M" : "size:L"];
for (const [name, pattern] of Object.entries(surfaces)) {
  if (files.some((path) => pattern.test(path))) labels.push("surface:" + name);
}
const endpoint = `repos/${repo}/issues/${number}/labels`;
const previous = JSON.parse(api(endpoint + "?per_page=100"));
for (const { name } of previous) {
  if (/^(surface:|size:)/.test(name) && !labels.includes(name)) {
    api("-X", "DELETE", endpoint + "/" + encodeURIComponent(name));
  }
}
api(
  "-X",
  "POST",
  endpoint,
  ...labels.flatMap((name) => ["-f", "labels[]=" + name])
);
console.log(labels.join(", "));
