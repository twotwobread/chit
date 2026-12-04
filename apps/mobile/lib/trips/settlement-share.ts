export type SettlementShareOutcome = 'opened' | 'dismissed' | 'failed' | 'busy';

/** 'opened' means the native handoff succeeded, not that money/message was delivered. */
export function createSettlementShareAction(deps: {
  kakao: (message: string) => Promise<unknown>;
  system: (message: string) => Promise<'opened' | 'dismissed'>;
}) {
  let busy = false;
  return async (message: string): Promise<SettlementShareOutcome> => {
    if (busy) return 'busy';
    busy = true;
    try {
      try {
        // This SDK resolves on handoff; it does not report delivery or later cancellation.
        await deps.kakao(message);
        return 'opened';
      } catch {
        return await deps.system(message);
      }
    } catch {
      return 'failed';
    } finally {
      busy = false;
    }
  };
}
