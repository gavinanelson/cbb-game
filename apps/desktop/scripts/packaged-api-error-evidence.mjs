const MAX_ERROR_MESSAGE_CHARACTERS = 512;
const MAX_ERROR_ISSUES = 24;
const MAX_ISSUE_PATH_SEGMENTS = 16;

function boundedString(value, maximum = MAX_ERROR_MESSAGE_CHARACTERS) {
  return typeof value === "string" && value.length > 0
    ? value.slice(0, maximum)
    : undefined;
}

function boundaryEnvelope(value) {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const envelope = {
    errorVersion:
      typeof value.errorVersion === "number" ? value.errorVersion : undefined,
    contractVersion:
      typeof value.contractVersion === "number"
        ? value.contractVersion
        : undefined,
    requestId: boundedString(value.requestId, 128),
    code: boundedString(value.code, 64),
    message: boundedString(value.message),
    retryable:
      typeof value.retryable === "boolean" ? value.retryable : undefined
  };
  return Object.fromEntries(
    Object.entries(envelope).filter(([, candidate]) => candidate !== undefined)
  );
}

function validationIssues(value) {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.slice(0, MAX_ERROR_ISSUES).map((issue) => {
    const record =
      typeof issue === "object" && issue !== null ? issue : Object.create(null);
    const path = Array.isArray(record.path)
      ? record.path
          .filter(
            (segment) =>
              typeof segment === "string" || typeof segment === "number"
          )
          .slice(0, MAX_ISSUE_PATH_SEGMENTS)
      : [];
    const code = boundedString(record.code, 64);
    const result = {
      message:
        boundedString(record.message) ?? "Response contract issue was redacted",
      path
    };
    if (code !== undefined) {
      result.code = code;
    }
    return result;
  });
}

export function describePackagedApiError(value) {
  const record =
    typeof value === "object" && value !== null ? value : Object.create(null);
  const envelope = boundaryEnvelope(record.envelope);
  const message =
    boundedString(record.message) ??
    envelope?.message ??
    boundedString(value) ??
    "Packaged API rejected without a structured message";
  const code = boundedString(record.code, 64) ?? envelope?.code;
  const issues = validationIssues(record.issues);
  return {
    name: boundedString(record.name, 128) ?? "UnknownError",
    message,
    ...(code === undefined ? {} : { code }),
    ...(envelope === undefined ? {} : { envelope }),
    ...(issues === undefined ? {} : { issues })
  };
}
