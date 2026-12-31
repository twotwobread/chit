import * as SecureStore from 'expo-secure-store';
import { getStoredAuthUser } from '../auth/client';
import { createTripExpense } from './expense-api';
import { createWalletTransaction, walletWriteUncertain } from './wallet-api';
import { walletJournal, type WalletWrite } from './wallet-recovery';

const storage = {
  getItem: SecureStore.getItemAsync,
  setItem: SecureStore.setItemAsync,
  removeItem: SecureStore.deleteItemAsync,
};
export function discardDamagedWalletWrite(userId: string, tripId: string) {
  return walletJournal(storage, userId, tripId, walletWriteUncertain).discardDamaged();
}

export function pendingWalletWrite(userId: string, tripId: string) {
  return walletJournal(storage, userId, tripId, walletWriteUncertain).read();
}

export async function submitWalletWrite(userId: string, tripId: string, entry: WalletWrite) {
  const journal = walletJournal(storage, userId, tripId, walletWriteUncertain);
  await journal.send(entry, async (saved) => {
    if ((await getStoredAuthUser()).id !== userId) throw new Error('Wallet session changed');
    if (saved.type === 'transaction') await createWalletTransaction(tripId, saved.body);
    else await createTripExpense(tripId, saved.body);
  });
}
