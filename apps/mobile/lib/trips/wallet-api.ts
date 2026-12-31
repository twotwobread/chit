import { TripsService, type WalletTransaction } from '@i-um/api-contract';
import { runAuthenticatedRequest, type AuthClientDeps } from '../auth/client';
import { apiErrorStatus } from '../auth/errors';

export function getTripWallet(tripId: string, auth?: AuthClientDeps) {
  return runAuthenticatedRequest(() => TripsService.getTripWallet(tripId), auth);
}

export function createWalletTransaction(tripId: string, body: WalletTransaction, auth?: AuthClientDeps) {
  return runAuthenticatedRequest(() => TripsService.createWalletTransaction(tripId, body), auth);
}

export function walletWriteUncertain(error: unknown) {
  const status = apiErrorStatus(error);
  return status === undefined || status === 408 || status >= 500;
}
