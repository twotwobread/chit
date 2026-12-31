import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStoredAuthUser } from '../auth/client';
import { createTripExpense } from './expense-api';
import { createWalletTransaction, walletWriteUncertain } from './wallet-api';
import { walletJournal, type WalletWrite } from './wallet-recovery';

export function pendingWalletWrite(userId: string, tripId: string) {
  return walletJournal(AsyncStorage, userId, tripId, walletWriteUncertain).read();
}

export async function submitWalletWrite(userId: string, tripId: string, entry: WalletWrite) {
  const journal = walletJournal(AsyncStorage, userId, tripId, walletWriteUncertain);
  await journal.send(entry, async (saved) => {
    if ((await getStoredAuthUser()).id !== userId) throw new Error('Wallet session changed');
    if (saved.type === 'transaction') await createWalletTransaction(tripId, saved.body);
    else await createTripExpense(tripId, saved.body);
  });
}
