import type { CreateQuickExpenseResponse } from '@i-um/api-contract';
import NetInfo from '@react-native-community/netinfo';
import { getStoredAuthUser } from '../auth/client';
import { isSessionAuthError } from '../auth/errors';
import { createQuickExpense, createTripExpense } from './expense-api';
import { offlineQuickExpenseStore } from './offline-quick-expense-async-storage';
import { syncOfflineQuickExpenses } from './offline-quick-expense-sync';

export function syncFullExpenses(
  tripId: string,
  ownerUserId: string,
  itemId?: string,
  onSaved?: (response: CreateQuickExpenseResponse) => void,
) {
  return syncOfflineQuickExpenses({
    store: offlineQuickExpenseStore,
    tripId,
    ownerUserId,
    itemId,
    onSaved,
    createQuickExpense,
    createTripExpense: async (trip, request) => {
      try {
        return await createTripExpense(trip, request);
      } catch (error) {
        if (isSessionAuthError(error)) throw Object.assign(new Error('로그인이 필요해요.'), { status: 401 });
        throw error;
      }
    },
    canSend: async () => {
      const network = await NetInfo.fetch();
      return (
        network.isConnected !== false &&
        network.isInternetReachable !== false &&
        (await getStoredAuthUser().catch(() => null))?.id === ownerUserId
      );
    },
  });
}
