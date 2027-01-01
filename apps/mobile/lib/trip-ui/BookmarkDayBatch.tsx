import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiError, type TripDay, type TripPlaceBookmark } from '@i-um/api-contract';

import { ChoiceChip, PrimaryButton, SecondaryButton, SectionCard, SelectableListRow, theme } from '../design';
import { createGooglePlaceScheduleItem } from '../places/client';
import { isDuplicateDayPlaceConfirmationError } from '../places/google-search';
import {
  batchAddFailureMessage,
  batchAddResultMessage,
  batchSkipReasonLabel,
  planBookmarkDayBatch,
  runBookmarkDayBatch,
  toggleBatchSelection,
  type BatchPlan,
} from '../places/bookmark-day-batch';
import { getTripDayItinerary } from '../trips/itinerary-api';
import { formatKoreanDateLabel } from '../trips/korean-date-label';
import { v3Text } from './V3Flat';

type Preview = { dayId: string; existingCount: number; plan: BatchPlan };

const v3 = theme.color.v3;

function dayLabel(day: TripDay): string {
  return `${day.dayOrder}일차 · ${formatKoreanDateLabel(day.date)}`;
}

function isDuplicateConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && isDuplicateDayPlaceConfirmationError(error.body);
}

/**
 * 가고 싶은 곳 여러 개를 골라 한 날의 일정 끝에 차례로 붙인다. 기존 일정 순서는 바꾸지 않고, 미리 보기에서
 * 이미 그날에 있는 장소와 중복 선택을 걸러낸다. 중간에 실패하면 날 일정을 다시 읽어 남은 곳만 이어서 추가한다.
 */
export function BookmarkDayBatch({
  tripId,
  days,
  bookmarks,
  disabled = false,
  onBusy,
}: {
  tripId: string;
  days: readonly TripDay[];
  bookmarks: readonly TripPlaceBookmark[];
  disabled?: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [dayId, setDayId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [needsRecheck, setNeedsRecheck] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const day = days.find((d) => d.id === dayId) ?? null;
  const locked = disabled || busy;
  const invalidate = () => {
    setPreview(null);
    setNeedsRecheck(false);
    setMessage('');
  };

  const guarded = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    onBusy(true);
    try {
      await fn();
    } finally {
      lock.current = false;
      if (active.current) {
        setBusy(false);
        onBusy(false);
      }
    }
  };

  const check = () =>
    guarded(async () => {
      if (!day) return;
      setMessage('');
      try {
        const itinerary = await getTripDayItinerary(tripId, day.id);
        if (!active.current) return;
        const onDay = itinerary.scheduleItems.flatMap((item) =>
          item.place.routablePlace ? [item.place.routablePlace.googlePlaceId] : [],
        );
        setPreview({
          dayId: day.id,
          existingCount: itinerary.scheduleItems.length,
          plan: planBookmarkDayBatch(bookmarks, selection, onDay),
        });
        setNeedsRecheck(false);
      } catch (error) {
        if (active.current) setMessage(batchAddFailureMessage(error instanceof ApiError ? error.status : undefined));
      }
    });

  const apply = () =>
    guarded(async () => {
      if (!preview || !day || preview.dayId !== day.id || !preview.plan.toAdd.length) return;
      const result = await runBookmarkDayBatch(preview.plan.toAdd, {
        append: (item) => createGooglePlaceScheduleItem(tripId, day.id, item.googlePlaceId, false, item.title),
        isDuplicate: isDuplicateConflict,
        isActive: () => active.current,
      });
      if (!active.current) return;
      const summary = batchAddResultMessage(dayLabel(day), result);
      if (result.failed) {
        const status = result.failed.error instanceof ApiError ? result.failed.error.status : undefined;
        setMessage(`${summary} ${batchAddFailureMessage(status)}`);
        setNeedsRecheck(true);
        return;
      }
      setMessage(summary);
      setSelection([]);
      setPreview(null);
    });

  const routableCount = bookmarks.filter((b) => b.place.routablePlace).length;
  if (routableCount < 2 || !days.length) return null;

  return (
    <SectionCard
      title="여러 곳 한 번에 일정에 넣기"
      helper="가고 싶은 곳을 고르고 날짜를 정하면, 그날 일정 끝에 고른 순서대로 붙여요. 기존 일정 순서는 그대로예요."
    >
      {!open ? (
        <SecondaryButton disabled={locked} label="장소 여러 곳 고르기" onPress={() => setOpen(true)} />
      ) : (
        <View style={styles.stack}>
          <Text style={styles.step}>1. 넣을 장소 고르기</Text>
          {bookmarks.map((b) => {
            const order = selection.indexOf(b.id);
            const routable = Boolean(b.place.routablePlace);
            return (
              <SelectableListRow
                key={b.id}
                disabled={locked || !routable}
                selected={order >= 0}
                title={order >= 0 ? `${order + 1}. ${b.place.name}` : b.place.name}
                subtitle={routable ? b.place.address : batchSkipReasonLabel['no-place']}
                actionLabel={order >= 0 ? '선택됨' : '선택'}
                onPress={() => {
                  setSelection((old) => toggleBatchSelection(old, b.id));
                  invalidate();
                }}
              />
            );
          })}
          <Text style={styles.step}>2. 날짜 고르기</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {days.map((d) => (
              <ChoiceChip
                key={d.id}
                disabled={locked}
                label={dayLabel(d)}
                selected={d.id === dayId}
                onPress={() => {
                  setDayId(d.id);
                  invalidate();
                }}
              />
            ))}
          </View>
          {!preview || needsRecheck ? (
            <PrimaryButton
              disabled={locked || !day || !selection.length}
              label={needsRecheck ? '일정 다시 확인하고 남은 곳 보기' : `선택한 ${selection.length}곳 미리 보기`}
              onPress={() => void check()}
            />
          ) : (
            <View style={styles.stack}>
              <Text style={styles.step}>3. 미리 보기</Text>
              <Text style={v3Text.caption}>
                {day ? dayLabel(day) : ''} 일정 {preview.existingCount}곳 뒤에 이어서 추가해요.
              </Text>
              {preview.plan.toAdd.map((item, index) => {
                const name = bookmarks.find((b) => b.id === item.bookmarkId)?.place.name ?? item.title;
                return (
                  <Text key={item.bookmarkId} style={styles.item}>
                    {preview.existingCount + index + 1}번째 · {name}
                  </Text>
                );
              })}
              {preview.plan.skipped.map((skip) => (
                <Text key={skip.bookmarkId} style={v3Text.caption}>
                  건너뜀 · {skip.name} — {batchSkipReasonLabel[skip.reason]}
                </Text>
              ))}
              <PrimaryButton
                disabled={locked || !preview.plan.toAdd.length}
                label={
                  preview.plan.toAdd.length ? `${preview.plan.toAdd.length}곳 일정에 추가` : '추가할 장소가 없어요'
                }
                onPress={() => void apply()}
              />
            </View>
          )}
          <SecondaryButton
            disabled={busy}
            label="닫기"
            onPress={() => {
              setOpen(false);
              setSelection([]);
              setDayId(null);
              invalidate();
            }}
          />
        </View>
      )}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={v3Text.caption}>
          {message}
        </Text>
      ) : null}
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[3] },
  item: {
    color: v3.ink,
    fontFamily: theme.font.family.regular,
    fontSize: 15,
    lineHeight: 22,
  },
  stack: { gap: theme.space[4] },
  step: {
    color: v3.ink,
    fontFamily: theme.font.family.bold,
    fontSize: 16,
    fontWeight: theme.font.weight.bold,
    lineHeight: 23,
  },
});
