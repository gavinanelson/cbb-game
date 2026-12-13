const TABLE_SEPARATOR_CELL = /^:?-{3,}:?$/;

export function parseMarkdownTable(document, heading) {
  const lines = document.split(/\r?\n/);
  const headingIndex = lines.findIndex((line) => line.trim() === heading);
  if (headingIndex === -1) {
    throw new Error(`Missing Markdown heading: ${heading}`);
  }
  let headerIndex = headingIndex + 1;
  while (
    headerIndex < lines.length &&
    !lines[headerIndex].trim().startsWith("|")
  ) {
    headerIndex += 1;
  }
  if (headerIndex >= lines.length) {
    throw new Error(`Missing Markdown table after heading: ${heading}`);
  }
  const headers = parseTableRow(lines[headerIndex]);
  const separator = parseTableRow(lines[headerIndex + 1] ?? "");
  if (
    headers.length === 0 ||
    separator.length !== headers.length ||
    !separator.every((cell) => TABLE_SEPARATOR_CELL.test(cell))
  ) {
    throw new Error(
      `Malformed Markdown table header after heading: ${heading}`
    );
  }
  const rows = [];
  for (let index = headerIndex + 2; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim().startsWith("|")) {
      break;
    }
    const cells = parseTableRow(line);
    if (cells.length !== headers.length) {
      throw new Error(
        `Malformed Markdown table row ${index + 1}: expected ${headers.length} cells, found ${cells.length}`
      );
    }
    rows.push({
      line: index + 1,
      values: Object.fromEntries(
        headers.map((header, cellIndex) => [header, cells[cellIndex]])
      )
    });
  }
  return { headers, rows };
}

export function parseTableRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) {
    return [];
  }
  return trimmed
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

export function extractRequirementIds(value) {
  return [
    ...value.matchAll(/\b(?:M(?:1[0-4]|[0-9])|AS(?:2[0-5]|1[0-9]|0[1-9]))\b/g)
  ]
    .map(([id]) => id)
    .filter((id, index, ids) => ids.indexOf(id) === index);
}

export function extractBacktickCommands(value) {
  return [...value.matchAll(/`([^`\r\n]+)`/g)]
    .map(([, command]) => command.trim())
    .filter((command) =>
      /^(?:cargo|npm|node|npx|python|pytest)\b/.test(command)
    );
}

export function extractMarkdownLinks(value) {
  return [...value.matchAll(/\[[^\]]+\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map(
    ([, target]) => target
  );
}
