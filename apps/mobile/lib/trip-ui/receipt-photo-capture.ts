import * as Files from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import type { ExpenseReceiptDraft } from '@i-um/api-contract';
import { ExpenseReceiptUploadError, createExpenseReceiptDraftFromCapture } from '../trips/expense-api';
import {
  buildReceiptOCRTextParts,
  validateKoreanReceiptTextParts,
  type ReceiptOCRTextPart,
} from '../trips/receipt-ocr';
import { recognizeKoreanReceiptText } from '../trips/receipt-ocr-native';
import { ReceiptPhotoAnalysisError, type ReceiptPhoto, type ReceiptPhotoFiles } from '../trips/receipt-photo-inbox';

function photoDir() {
  if (!Files.documentDirectory) throw new Error('No document directory');
  return Files.documentDirectory + 'receipt-photos/';
}

/** Photos live in app-private document storage so OS cache purges cannot lose them before analysis. */
export const receiptPhotoFiles: ReceiptPhotoFiles = {
  keep: async (sourceUri, id) => {
    const dir = photoDir();
    await Files.makeDirectoryAsync(dir, { intermediates: true });
    const to = dir + id.replace(/[^a-z0-9]/gi, '') + '.jpg';
    await Files.copyAsync({ from: sourceUri, to });
    return to;
  },
  discard: (uri) => Files.deleteAsync(uri, { idempotent: true }),
};

export type ReceiptPhotoCapture = { status: 'captured'; uri: string } | { status: 'canceled' } | { status: 'denied' };

export async function captureReceiptPhoto(): Promise<ReceiptPhotoCapture> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return { status: 'denied' };
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, exif: false });
  const uri = result.canceled ? undefined : result.assets[0]?.uri;
  return uri ? { status: 'captured', uri } : { status: 'canceled' };
}

/** Reuses the scanner's on-device OCR and the existing receipt draft API for a single-shot photo. */
export async function analyzeReceiptPhoto(
  tripId: string,
  photo: ReceiptPhoto,
  saveParts: (parts: ReceiptOCRTextPart[]) => Promise<void>,
): Promise<ExpenseReceiptDraft> {
  let ocrTextParts = photo.submittedParts;
  if (!ocrTextParts) {
    let text: string;
    try {
      text = await recognizeKoreanReceiptText(photo.uri, { role: 'single' });
    } catch {
      throw new ReceiptPhotoAnalysisError('unreadable');
    }
    ocrTextParts = buildReceiptOCRTextParts({ mode: 'single', parts: [{ role: 'single', text }] });
    const validation = validateKoreanReceiptTextParts(ocrTextParts);
    if (!validation.ok) throw new ReceiptPhotoAnalysisError(validation.reason);
    await saveParts(ocrTextParts);
  }
  try {
    const response = await createExpenseReceiptDraftFromCapture({
      tripId,
      operationKey: photo.id,
      captureMode: 'single',
      ocrTextParts,
      images: [{ role: 'single', uri: photo.uri, contentType: 'image/jpeg', fileName: 'single-receipt.jpg' }],
    });
    return response.draft;
  } catch (error) {
    if (error instanceof ExpenseReceiptUploadError && error.operationState)
      throw new ReceiptPhotoAnalysisError(error.operationState);
    if (error instanceof ExpenseReceiptUploadError && error.status === 422)
      throw new ReceiptPhotoAnalysisError('unsupported-language');
    if (error instanceof ExpenseReceiptUploadError && error.status === 413)
      throw new ReceiptPhotoAnalysisError('too-large');
    throw error;
  }
}
