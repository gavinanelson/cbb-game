#!/usr/bin/env node
import process from "node:process";
import { computeFingerprints } from "./lib/fingerprint.mjs";
import { readJson } from "./lib/common.mjs";
import {
  retrovalidateAcceptedEvidence,
  validateManifest,
  validateRepository,
  validateSamples
} from "./lib/validator.mjs";
import { formatStatusTable, getStatus, resumeAdvice } from "./lib/status.mjs";

function valuesAfter(arguments_, flag) {
  const values = [];
  for (let index = 0; index < arguments_.length; index += 1) {
    if (arguments_[index] === flag && arguments_[index + 1])
      values.push(arguments_[index + 1]);
  }
  return values;
}

function valueAfter(arguments_, flag, fallback) {
  return valuesAfter(arguments_, flag).at(-1) ?? fallback;
}

function printResult(result, asJson = true) {
  process.stdout.write(
    asJson ? `${JSON.stringify(result, null, 2)}\n` : `${result}\n`
  );
}

async function main() {
  const [, , command = "help", ...arguments_] = process.argv;
  const json = arguments_.includes("--json");
  if (command === "fingerprint") {
    const result = await computeFingerprints({
      buildOutputs: valuesAfter(arguments_, "--build-output"),
      fixturePath: valueAfter(
        arguments_,
        "--fixture",
        "quality/fixtures/catalog-pointer.json"
      ),
      scenarioPath: valueAfter(
        arguments_,
        "--scenario",
        "quality/scenarios/fnd005-registry-validation.json"
      ),
      viewport: valueAfter(arguments_, "--viewport", "non-ui"),
      inputMode: valueAfter(arguments_, "--input-mode", "non-ui-command")
    });
    printResult(result);
    return;
  }
  if (command === "validate") {
    const manifestPath = valueAfter(arguments_, "--manifest");
    let result;
    if (manifestPath) {
      result = await validateManifest(await readJson(manifestPath), {
        registry: await readJson("quality/work-items.json"),
        ledger: await readJson("quality/evidence-ledger.json"),
        manifestPath
      });
    } else {
      const repository = await validateRepository();
      const samples = await validateSamples();
      const retrovalidation = await retrovalidateAcceptedEvidence();
      const valid = repository.valid && samples.valid && retrovalidation.valid;
      result = { valid, repository, samples, retrovalidation };
    }
    printResult(result);
    if (!result.valid) process.exitCode = 1;
    return;
  }
  if (command === "samples") {
    const result = await validateSamples();
    printResult(result);
    if (!result.valid) process.exitCode = 1;
    return;
  }
  if (command === "retrovalidate") {
    const result = await retrovalidateAcceptedEvidence();
    printResult(result);
    if (!result.valid) process.exitCode = 1;
    return;
  }
  if (command === "status") {
    const status = await getStatus();
    printResult(json ? status : formatStatusTable(status), json);
    if (!status.valid) process.exitCode = 1;
    return;
  }
  if (command === "resume") {
    const result = resumeAdvice(await getStatus());
    printResult(result);
    if (!result.valid) process.exitCode = 1;
    return;
  }
  printResult({
    usage: [
      "quality:fingerprint -- [--build-output PATH] [--fixture PATH] [--scenario PATH]",
      "quality:validate -- [--manifest PATH]",
      "quality:samples",
      "quality:retrovalidate",
      "quality:status -- [--json]",
      "quality:resume"
    ]
  });
}

main().catch((error) => {
  process.stderr.write(`${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
