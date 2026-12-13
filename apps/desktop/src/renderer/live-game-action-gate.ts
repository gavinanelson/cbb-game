export interface LiveGameActionGate {
  current: boolean;
}

export function claimLiveGameAction(gate: LiveGameActionGate): boolean {
  if (gate.current) return false;
  gate.current = true;
  return true;
}

export function releaseLiveGameAction(gate: LiveGameActionGate): void {
  gate.current = false;
}
