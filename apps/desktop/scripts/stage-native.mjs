import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseNativeBuildProfile,
  stageNativeBuild
} from "./native-staging.mjs";

const desktopRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const profile = parseNativeBuildProfile(process.argv[2]);
const staged = await stageNativeBuild({ desktopRoot, profile });

console.log(
  `Staged ${staged.profile} native loader and ${staged.binding} in ${staged.destination}`
);
