import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { basename } from "node:path";

const [command, ...files] = process.argv.slice(2);
if (command === "capture") {
  const names = files.length
    ? files
    : ["premium-dashboard-1680.png", "premium-schedule-1680.png"];
  if (
    names.length > 3 ||
    names.some((name) => !/^premium-[a-z0-9-]+\.png$/.test(name))
  ) {
    throw new Error(
      "Choose one to three fixture filenames from run-visual-capture.mjs."
    );
  }
  for (const [script, workspace] of [
    ["build", "contracts"],
    ["build", "data-packs"],
    ["capture:visual", "desktop"]
  ]) {
    execFileSync(
      process.execPath,
      [
        process.env.npm_execpath,
        "run",
        script,
        "--workspace",
        "@cbb/" + workspace
      ],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          CBB_VISUAL_CAPTURE_FILES: names.join(","),
          CBB_PR_SCREENSHOTS: "1"
        }
      }
    );
  }
  console.log("Review these fixture previews before publishing:");
  for (const name of names) console.log("output/pr-screenshots/" + name);
} else if (command === "publish") {
  if (!files.length || files.length > 3)
    throw new Error("Specify one to three reviewed PNG files.");
  const git = (args, input) =>
    execFileSync("git", args, { input, encoding: "utf8" }).trim();
  const repo = "gavinanelson/cbb-game";
  const url = "https://github.com/" + repo;
  const remote = git(["remote", "get-url", "--push", "origin"]).replace(
    /\.git$/,
    ""
  );
  if (![url, "git@github.com:" + repo].includes(remote))
    throw new Error("Expected the private game origin.");
  const head = git(["rev-parse", "HEAD"]);
  const branch = git(["symbolic-ref", "HEAD"]);
  if (
    git(["status", "--porcelain"]) ||
    !git(["ls-remote", "--refs", "origin", branch]).startsWith(head + "\t")
  ) {
    throw new Error(
      "Commit and push the reviewed source first. Use a clean worktree."
    );
  }
  // Never stage screenshots or include source files, profiles or saves in the image tree.
  const names = new Set();
  let bytes = 0;
  const entries = files.map((file) => {
    const name = basename(file);
    const stat = lstatSync(file);
    bytes += stat.size;
    if (
      !stat.isFile() ||
      !/^[a-zA-Z0-9_-]+\.png$/.test(name) ||
      names.has(name) ||
      bytes > 2 * 1024 * 1024
    ) {
      throw new Error("Use unique, simple PNG names and at most 2 MiB total.");
    }
    names.add(name);
    const data = readFileSync(file);
    if (
      data.subarray(0, 16).toString("hex") !==
        "89504e470d0a1a0a0000000d49484452" ||
      data.subarray(-12).toString("hex") !== "0000000049454e44ae426082"
    ) {
      throw new Error("Invalid PNG: " + name);
    }
    return (
      "100644 blob " + git(["hash-object", "-w", "--stdin"], data) + "\t" + name
    );
  });
  const tree = git(["mktree"], entries.join("\n") + "\n");
  const ref = "refs/heads/pr-screenshots";
  const parent = git(["ls-remote", "--refs", "origin", ref]).split("\t")[0];
  if (parent) git(["fetch", "--no-tags", "origin", ref]);
  const commit = git([
    "commit-tree",
    tree,
    ...(parent ? ["-p", parent] : []),
    "-m",
    "Reviewed previews for " + head
  ]);
  // An ordinary fast-forward push rejects a race with another agent.
  git(["push", "origin", commit + ":" + ref]);
  console.log("Source `" + head.slice(0, 12) + "`\n");
  for (const name of names) {
    const title = name.slice(0, -4).replaceAll("-", " ");
    const link = url + "/blob/" + commit + "/" + name;
    console.log("[![" + title + "](" + link + "?raw=true)](" + link + ")\n");
  }
} else {
  throw new Error(
    "Use npm run pr:screenshots or npm run pr:publish -- <reviewed PNGs>."
  );
}
