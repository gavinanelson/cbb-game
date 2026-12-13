export interface UtilityIntegrationGuardContext {
  enabled: string | undefined;
  isPackaged: boolean;
  nodeEnvironment: string | undefined;
}

export function isUtilityIntegrationControlAllowed(
  context: UtilityIntegrationGuardContext
): boolean {
  return (
    context.enabled === "1" &&
    context.nodeEnvironment === "test" &&
    !context.isPackaged
  );
}

export function assertUtilityIntegrationControlAllowed(
  context: UtilityIntegrationGuardContext
): void {
  if (!isUtilityIntegrationControlAllowed(context)) {
    throw new Error(
      "Utility integration controls require an unpackaged test process and the explicit integration guard"
    );
  }
}
