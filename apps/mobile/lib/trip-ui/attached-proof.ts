import { fromByteArray } from 'base64-js';
import { fetch } from 'expo/fetch';
import * as Files from 'expo-file-system/legacy';
import { openExpenseReceipt } from '../trips/expense-api';
import { readProof } from '../trips/proof-image';

export async function readAttachedProof(tripId: string, expenseId: string) {
  const receipt = await openExpenseReceipt(tripId, expenseId);
  const response = await fetch(receipt.url, { headers: { 'Cache-Control': 'no-store' } });
  if (!response.ok) throw new Error('Receipt unavailable');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== receipt.byteSize) throw new Error('Incomplete receipt');
  const base64 = fromByteArray(bytes);
  if (receipt.contentType === 'image/jpeg') return readProof(base64);

  // Decode the authorized bytes locally. The signed URL never enters the exported image.
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  const converted = await manipulateAsync('data:' + receipt.contentType + ';base64,' + base64, [], {
    format: SaveFormat.JPEG,
    base64: true,
    compress: 1,
  });
  try {
    return readProof(converted.base64 ?? '');
  } finally {
    await Files.deleteAsync(converted.uri, { idempotent: true });
  }
}
