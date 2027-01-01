import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getStoredAuthUser } from '../lib/auth/client';
import { Card, InlineAction, ScreenBackground, theme } from '../lib/design';
import { ReceiptCandidateReview } from '../lib/trip-ui/ReceiptCandidateReview';
import { receiptPhotoFiles } from '../lib/trip-ui/receipt-photo-capture';
import { V3Label } from '../lib/trip-ui/SecondaryScreenRows';
import { remainingReceiptCount, type ReceiptReview } from '../lib/trips/receipt-candidates';
import { receiptPhotoInbox, storedPhotoTrips } from '../lib/trips/receipt-photo-inbox';
import { localDateString } from '../lib/trips/status';

type LocalReview = { tripId: string; review: ReceiptReview };

export default function StoredReceiptReviews() {
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<LocalReview[]>([]);
  const [open, setOpen] = useState('');
  const [user, setUser] = useState('');
  const [message, setMessage] = useState('');
  useFocusEffect(
    useCallback(() => {
      let live = true;
      setRows([]);
      setOpen('');
      setUser('');
      setMessage('기기에 보관한 사진을 찾고 있어요.');
      void (async () => {
        const { id } = await getStoredAuthUser();
        const trips = storedPhotoTrips(await AsyncStorage.getAllKeys(), id);
        const saved = await Promise.all(
          trips.map(async (tripId) => ({
            tripId,
            review: await receiptPhotoInbox(AsyncStorage, receiptPhotoFiles, id, tripId).review(),
          })),
        );
        if (!live) return;
        const available = saved.filter((row) => row.review.photos.length);
        setUser(id);
        setRows(available);
        setOpen(available.length === 1 ? available[0].tripId : '');
        setMessage(available.length ? '' : '기기에 보관한 영수증 사진이 없어요.');
      })().catch(() => {
        if (live) setMessage('기기의 영수증을 열지 못했어요.');
      });
      return () => {
        live = false;
      };
    }, []),
  );
  return (
    <ScreenBackground>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          gap: theme.space[3],
          padding: theme.space[4],
          paddingTop: insets.top + theme.space[3],
          paddingBottom: insets.bottom + theme.space[5],
        }}
      >
        <InlineAction label="홈으로" onPress={() => router.replace('/')} />
        <V3Label>기기에 보관한 영수증</V3Label>
        {message ? <V3Label>{message}</V3Label> : null}
        {rows.map(({ tripId, review }) => (
          <Card key={tripId}>
            <InlineAction
              label={`${review.tripName || review.candidates[0]?.title || new Date(review.photos[0].capturedAt).toLocaleDateString('ko-KR') + ' 촬영'} · 미정리 ${remainingReceiptCount(review)}건`}
              expanded={open === tripId}
              onPress={() => setOpen(open === tripId ? '' : tripId)}
            />
            {open === tripId && (
              <ReceiptCandidateReview
                inbox={receiptPhotoInbox(AsyncStorage, receiptPhotoFiles, user, tripId)}
                review={review}
                user={user}
                tripId={tripId}
                currency={review.candidates[0]?.currency ?? 'KRW'}
                payers={[]}
                date={localDateString()}
                disabled={false}
                refresh={(next) =>
                  setRows((all) => all.map((row) => (row.tripId === tripId ? { tripId, review: next } : row)))
                }
              />
            )}
          </Card>
        ))}
      </ScrollView>
    </ScreenBackground>
  );
}
