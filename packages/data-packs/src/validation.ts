import { z } from "zod";

import {
  baseDataPackSchema,
  dataPackSchema,
  identityOverrideDataPackSchema,
  type BaseDataPack,
  type DataPack,
  type IdentityOverrideDataPack
} from "./schemas.js";

export interface DataPackValidationIssue {
  path: string;
  message: string;
}

export function parseDataPack(input: unknown): DataPack {
  return dataPackSchema.parse(input);
}

export function parseBaseDataPack(input: unknown): BaseDataPack {
  return baseDataPackSchema.parse(input);
}

export function parseIdentityOverrideDataPack(
  input: unknown
): IdentityOverrideDataPack {
  return identityOverrideDataPackSchema.parse(input);
}

export function getDataPackValidationIssues(
  error: unknown
): DataPackValidationIssue[] {
  if (!(error instanceof z.ZodError)) {
    return [
      {
        path: "",
        message:
          error instanceof Error ? error.message : "Unknown validation error"
      }
    ];
  }

  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message
  }));
}
