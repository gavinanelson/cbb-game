import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { load } from "js-yaml";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const WORKFLOW_DIRECTORY = resolve(ROOT, ".github/workflows");

const PINNED_ACTIONS = new Map([
  ["actions/download-artifact", "634f93cb2916e3fdff6788551b99b062d0335ce0"],
  ["google-github-actions/auth", "7c6bc770dae815cd3e89ee6cdf493a5fab2cc093"],
  ["actions/cache", "0057852bfaa89a56745cba8c7296529d2fc39830"],
  ["actions/checkout", "11d5960a326750d5838078e36cf38b85af677262"],
  ["actions/setup-node", "49933ea5288caeca8642d1e84afbd3f7d6820020"],
  ["actions/upload-artifact", "ea165f8d65b6e75b540449e92b4886f43607fa02"],
  ["Swatinem/rust-cache", "42dc69e1aa15d09112580998cf2ef0119e2e91ae"],
  ["dtolnay/rust-toolchain", "4cda84d5c5c54efe2404f9d843567869ab1699d4"]
]);

function runBlocks(source) {
  const lines = source.split(/\r?\n/);
  const blocks = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index]?.match(/^(\s*)(?:-\s*)?run:\s*(.*)$/);
    if (!match) {
      continue;
    }
    const indentation = match[1]?.length ?? 0;
    const block = [match[2] ?? ""];
    for (let next = index + 1; next < lines.length; next += 1) {
      const line = lines[next] ?? "";
      if (line.trim() && line.search(/\S/) <= indentation) {
        break;
      }
      block.push(line);
    }
    blocks.push(block.join("\n"));
  }
  return blocks;
}

export function auditWorkflowText(name, source) {
  const failures = [];
  const requireText = (pattern, message) => {
    if (!pattern.test(source)) {
      failures.push(message);
    }
  };

  requireText(
    /^permissions:\s*\n\s+contents:\s+read\s*$/m,
    "top-level permissions must be contents: read"
  );
  requireText(
    /concurrency:[\s\S]*?cancel-in-progress:\s+true/,
    "superseded runs must be cancelled"
  );
  requireText(/NODE_VERSION:\s+24\.18\.0/, "Node must be pinned to 24.18.0");
  requireText(/NPM_VERSION:\s+11\.16\.0/, "npm must be pinned to 11.16.0");
  requireText(/RUST_VERSION:\s+1\.97\.1/, "Rust must be pinned to 1.97.1");
  requireText(
    /\brun:\s+npm ci\s*$/m,
    "dependency installation must use npm ci"
  );

  if (/\bpull_request_target\s*:/.test(source)) {
    failures.push("pull_request_target is prohibited for repository code");
  }
  if (/\b(?:write-all|contents:\s+write)\b/.test(source)) {
    failures.push("verification/package workflows may not grant write access");
  }
  if (/--publish\s+(?!never\b)\S+/.test(source)) {
    failures.push(
      "package publication is prohibited in verification workflows"
    );
  }
  if (runBlocks(source).some((block) => /\${{\s*secrets\./.test(block))) {
    failures.push("secrets may not be interpolated into shell commands");
  }

  for (const match of source.matchAll(
    /^\s*(?:-\s*)?uses:\s+([^@\s#]+)@([^\s#]+)(?:\s+#.*)?$/gm
  )) {
    const action = match[1] ?? "";
    const reference = match[2] ?? "";
    const expected = PINNED_ACTIONS.get(action);
    if (!/^[0-9a-f]{40}$/.test(reference)) {
      failures.push(`${action} must use an immutable 40-character commit`);
    } else if (expected === undefined) {
      failures.push(`${action} is not in the reviewed action allowlist`);
    } else if (reference !== expected) {
      failures.push(`${action} is not pinned to its reviewed commit`);
    }
  }

  if (name === "play-internal.yml") {
    const workflow = load(source);
    const { bundle, publish } = workflow.jobs;
    const requested = [
      "vars.PLAY_INTERNAL_ENABLED == 'true'",
      "github.ref == 'refs/heads/main'",
      "inputs.revision == github.sha"
    ].join(" && ");
    const check = bundle?.steps?.[0];
    if (
      !isDeepStrictEqual(Object.keys(workflow.on ?? {}), [
        "workflow_dispatch"
      ]) ||
      workflow.on.workflow_dispatch?.inputs?.revision?.required !== true ||
      bundle?.if !== requested ||
      check?.run?.trim() !==
        `set -euo pipefail
result=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=$GITHUB_SHA&per_page=1" --jq '.workflow_runs[0].conclusion')
[[ "$result" == success ]]` ||
      check.if !== undefined ||
      check["continue-on-error"] !== undefined ||
      bundle["continue-on-error"] !== undefined ||
      Object.keys(workflow.jobs).length !== 2
    ) {
      failures.push(
        "Play releases require a requested, verified main revision"
      );
    }
    if (
      !isDeepStrictEqual(workflow.permissions, { contents: "read" }) ||
      !isDeepStrictEqual(bundle?.permissions, {
        contents: "read",
        actions: "read"
      }) ||
      /secrets\.|id-token|google-github-actions|environment/.test(
        JSON.stringify(bundle)
      ) ||
      bundle?.["runs-on"] !== "ubuntu-24.04"
    ) {
      failures.push(
        "Android compilation must not receive publishing credentials"
      );
    }
    if (
      publish?.needs !== "bundle" ||
      publish.environment !== "play-internal" ||
      publish.if ||
      publish["runs-on"] !== "ubuntu-24.04" ||
      !isDeepStrictEqual(publish.permissions, {
        contents: "read",
        "id-token": "write"
      }) ||
      !isDeepStrictEqual(publish.concurrency, {
        group: "play-publish",
        "cancel-in-progress": false
      })
    ) {
      failures.push("Play signing requires a separate protected job");
    }
    const steps = publish?.steps ?? [];
    const latest = steps.findIndex((s) => s.id === "latest");
    if (
      latest < 0 ||
      !steps[latest].run?.includes('[[ "$head" == "$GITHUB_SHA" ]]') ||
      steps.slice(latest + 1).length !== 3 ||
      steps
        .slice(latest + 1)
        .some((s) => s.if !== "steps.latest.outputs.current == 'true'") ||
      steps.at(-1)?.run !== "node apps/android/publish.mjs"
    ) {
      failures.push(
        "Superseded Android bundles must not be signed or published"
      );
    }
  } else if (
    /google-github-actions\/auth@|id-token:\s*write|secrets\.PLAY_/.test(source)
  ) {
    failures.push(
      "Only the Play release workflow may use publishing credentials"
    );
  }

  if (name === "ci.yml") {
    const linux =
      "&linux-runner ${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name != github.repository && 'ubuntu-24.04' || 'sengi-basic-2-ubuntu-2404' }}";
    const runners = [...source.matchAll(/^    runs-on: (.+)$/gm)].map(
      (match) => match[1]
    );
    if (
      !runners.includes(linux) ||
      runners.some(
        (runner) => ![linux, "*linux-runner", "windows-2022"].includes(runner)
      )
    ) {
      failures.push(
        "Linux jobs must use Sengi Basic 2 and route fork PRs to GitHub Ubuntu 24.04"
      );
    }
    requireText(
      /CBB_RUNNER_LABEL: \*linux-runner/,
      "Electron setup must use the Linux runner selection"
    );
    requireText(
      /npm-Linux-x64-node-\${{\s*env\.NODE_VERSION\s*}}-npm-\${{\s*env\.NPM_VERSION\s*}}-\${{\s*hashFiles\('package-lock\.json'\)\s*}}/,
      "npm cache identity must include OS, architecture, toolchains, and lockfile"
    );
  }

  if (name === "package.yml") {
    for (const fragment of [
      "runner: sengi-basic-2-ubuntu-2404",
      "CBB_RUNNER_LABEL: ${{ matrix.runner }}",
      "arch: x64",
      "runner: windows-2022",
      "runner: macos-15",
      "arch: arm64",
      "builder_script: builder:linux",
      "builder_script: builder:win",
      "builder_script: builder:mac",
      'CSC_IDENTITY_AUTO_DISCOVERY: "false"',
      "CBB_PACKAGE_MODE: unsigned",
      "npm run test:native-boundary:staged",
      "npm run test:utility-process:staged",
      "npm run smoke:package",
      "npm run package:evidence"
    ]) {
      if (!source.includes(fragment)) {
        failures.push(`package matrix is missing ${JSON.stringify(fragment)}`);
      }
    }
    requireText(
      /key:\s+npm-\${{\s*matrix\.id\s*}}-node-\${{\s*env\.NODE_VERSION\s*}}-npm-\${{\s*env\.NPM_VERSION\s*}}-\${{\s*hashFiles\('package-lock\.json'\)\s*}}/,
      "package npm cache must include matrix OS/architecture, toolchains, and lockfile"
    );
    requireText(
      /name:\s+cbb-dynasty-\${{\s*matrix\.id\s*}}-unsigned-\${{\s*github\.sha\s*}}/,
      "package artifact names must include target, unsigned status, and commit"
    );
  }

  return failures;
}

export async function auditRepositoryWorkflows(directory = WORKFLOW_DIRECTORY) {
  const failures = [];
  const files = (await readdir(directory))
    .filter((file) => /\.ya?ml$/.test(file))
    .sort();
  for (const file of files) {
    const source = await readFile(resolve(directory, file), "utf8");
    for (const failure of auditWorkflowText(file, source)) {
      failures.push(`${file}: ${failure}`);
    }
  }
  return { failures, files };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { failures, files } = await auditRepositoryWorkflows();
  for (const file of files) {
    console.log(`Checked workflow policy: ${file}`);
  }
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAIL ${failure}`);
    }
    process.exitCode = 1;
  } else {
    console.log("Workflow policy passed");
  }
}
