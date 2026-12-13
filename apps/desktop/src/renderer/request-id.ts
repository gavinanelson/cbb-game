const rendererPageSession =
  typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.floor(
        Math.random() * Number.MAX_SAFE_INTEGER
      ).toString(36)}`;

const namespaceSequences = new Map<string, number>();

export function createRendererRequestId(
  namespace: string,
  scope: string
): string {
  const sequence = (namespaceSequences.get(namespace) ?? 0) + 1;
  namespaceSequences.set(namespace, sequence);
  return `${namespace}-${rendererPageSession}-${scope}-${sequence}`;
}
