import { spawnSync } from "node:child_process";

export function commandForPlatform(command, platform = process.platform) {
  return platform === "win32" && command === "npm" ? "npm.cmd" : command;
}

export function runCommand(command, args, options = {}) {
  const executable = commandForPlatform(command, options.platform);
  const result = spawnSync(executable, args, {
    cwd: options.cwd,
    encoding: "utf8",
    env: options.env,
    shell: false
  });

  if (result.error) {
    throw new Error(`Could not run ${command}: ${result.error.message}`);
  }

  const stdout = result.stdout?.trim() ?? "";
  const stderr = result.stderr?.trim() ?? "";
  if (result.status !== 0) {
    const detail = [stderr, stdout].filter(Boolean).join("\n");
    throw new Error(
      `${command} ${args.join(" ")} exited with ${result.status}${detail ? `:\n${detail}` : ""}`
    );
  }

  return { stderr, stdout };
}

export function extractSemanticVersion(output) {
  const match = String(output).match(/(?:^|\s|v)(\d+\.\d+\.\d+)(?=\s|$|-)/);
  if (!match) {
    throw new Error(
      `Could not find a semantic version in: ${JSON.stringify(output)}`
    );
  }
  return match[1];
}

export function exactVersion(output, expected) {
  return extractSemanticVersion(output) === expected;
}
