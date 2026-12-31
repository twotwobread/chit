import type { CreateTripExpenseRequest, WalletTransaction } from '@i-um/api-contract';

export type WalletWrite =
  | { type: 'expense'; body: CreateTripExpenseRequest }
  | { type: 'transaction'; body: WalletTransaction };
type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
const active = new Set<string>();

export function walletJournal(storage: Storage, user: string, trip: string, uncertain: (error: unknown) => boolean) {
  const key = 'chit.wallet.pending.v1.' + user + '.' + trip;
  async function read(): Promise<WalletWrite | null> {
    const value = await storage.getItem(key);
    if (value === null) return null;
    try {
      const entry = JSON.parse(value) as WalletWrite;
      if (
        typeof entry?.body?.requestId !== 'string' ||
        !entry.body.requestId.trim() ||
        !Number.isSafeInteger(entry.body.amountMinor) ||
        !['expense', 'transaction'].includes(entry.type)
      )
        throw new WalletDataError();
      return entry;
    } catch {
      throw new WalletDataError();
    }
  }
  async function discardDamaged() {
    if (active.has(key)) throw new WalletPendingError();
    active.add(key);
    try {
      await read();
    } catch (error) {
      if (!(error instanceof WalletDataError)) throw error;
      await storage.removeItem(key);
    } finally {
      active.delete(key);
    }
  }
  async function send(entry: WalletWrite, write: (entry: WalletWrite) => Promise<unknown>) {
    if (active.has(key) || !entry.body.requestId) throw new Error('Wallet write unavailable');
    active.add(key);
    try {
      const saved = await read();
      if (saved && saved.body.requestId !== entry.body.requestId) throw new WalletPendingError();
      if (!saved) await storage.setItem(key, JSON.stringify(entry));
      try {
        await write(saved ?? entry);
      } catch (error) {
        if (!uncertain(error)) await storage.removeItem(key);
        throw error;
      }
      await storage.removeItem(key);
    } finally {
      active.delete(key);
    }
  }
  return { send, read, discardDamaged };
}
export class WalletPendingError extends Error {}

export class WalletDataError extends Error {}
