import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import type { GooglePlaceSearchResult, TripPlaceSummary } from '@i-um/api-contract';
import { createGoogleTripPlaceBookmark, searchGooglePlaces } from '../places/client';
import { listTripPlaces } from '../trips/trip-api';
import { receiptPlaceActions, resemblesReceiptPlace } from '../trips/expense-place';
import { theme } from '../design';
import { BottomSheet } from './BottomSheet';
import { V3ListRow } from './SecondaryScreenRows';
import { styles } from './QuickExpenseEntryStyles';

type Props = {
  tripId: string;
  dayId?: string;
  name?: string;
  address?: string;
  selectedId: string | null;
  disabled: boolean;
  hasSchedule?: boolean;
  onSelect: (id: string | null) => void;
};

export function ExpensePlacePicker({
  tripId,
  dayId,
  name = '',
  address = '',
  selectedId,
  disabled,
  hasSchedule,
  onSelect,
}: Props) {
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<TripPlaceSummary[]>([]);
  const [reload, setReload] = useState(0);
  const [listStatus, setListStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [results, setResults] = useState<GooglePlaceSearchResult[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setListStatus('loading');
    listTripPlaces(tripId)
      .then((response) => {
        if (active) {
          setPlaces(response.places);
          setListStatus('ready');
        }
      })
      .catch(() => {
        if (active) setListStatus('failed');
      });
    return () => {
      active = false;
    };
  }, [tripId, reload]);

  async function run(action: () => Promise<void>, error: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch {
      if (mounted.current) setMessage(error);
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function select(id: string | null) {
    onSelect(id);
    setOpen(false);
  }

  const matches = (place: TripPlaceSummary) => resemblesReceiptPlace(place, name, address);
  const ordered = [...places.filter(matches), ...places.filter((place) => !matches(place))];
  const suggestion = places.find(matches);
  const google = receiptPlaceActions(tripId, dayId, name, address, {
    search: searchGooglePlaces,
    bookmark: createGoogleTripPlaceBookmark,
  });
  const selected = places.find((place) => place.id === selectedId);
  return (
    <>
      <V3ListRow
        label="여행 장소 연결"
        caption={
          selected?.name ??
          (selectedId
            ? '장소 연결됨 · 변경하기'
            : suggestion
              ? `영수증과 비슷한 장소 · ${suggestion.name}`
              : '일정 없이 장소 선택')
        }
        disclosure="expand"
        disabled={disabled}
        onPress={() => {
          setOpen(true);
          setResults([]);
          setMessage('');
        }}
      />
      <BottomSheet
        flat
        scrollable
        visible={open}
        onClose={() => {
          if (!lock.current) setOpen(false);
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ fontFamily: theme.font.family.display, fontSize: theme.font.size.title, color: theme.color.v3.ink }}
        >
          여행 장소 선택
        </Text>
        {(selectedId || hasSchedule) && (
          <V3ListRow label="연결 해제하고 지출명으로 입력" disabled={busy} onPress={() => select(null)} />
        )}
        {listStatus === 'failed' && (
          <V3ListRow
            label="여행 장소 다시 불러오기"
            caption="목록을 불러오지 못했어요."
            onPress={() => setReload((current) => current + 1)}
          />
        )}
        {listStatus === 'loading' && (
          <Text accessibilityLiveRegion="polite" style={styles.helper}>
            여행 장소를 불러오는 중…
          </Text>
        )}
        {listStatus === 'ready' && !places.length && <Text style={styles.helper}>등록된 여행 장소가 없어요.</Text>}
        {ordered.map((place) => (
          <V3ListRow
            key={place.id}
            label={place.name}
            caption={place.address}
            trailing={matches(place) ? '영수증 후보 · 재사용' : place.id === selectedId ? '선택됨' : undefined}
            disabled={busy}
            onPress={() => select(place.id)}
          />
        ))}
        {google.query && dayId ? (
          <V3ListRow
            label="Google에서 영수증 장소 검색"
            caption={google.query}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                setResults([]);
                const matches = await google.search();
                if (!mounted.current) return;
                setResults(matches);
                if (!matches.length) setMessage('일치하는 결과가 없어요. 영수증 정보로 직접 등록할 수 있어요.');
              }, '검색하지 못했어요. 다시 검색하거나 영수증 정보로 직접 등록해주세요.')
            }
          />
        ) : null}
        {results.map((result) => (
          <V3ListRow
            key={result.googlePlaceId}
            label={result.displayName}
            caption={result.formattedAddress}
            accessibilityLabel={`${result.displayName}, ${result.formattedAddress}, 북마크에 저장하고 연결`}
            trailing="북마크에 저장하고 연결"
            trailingTone="accent"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const place = await google.bookmark(result.googlePlaceId);
                if (!mounted.current) return;
                setPlaces((current) => [...current.filter((item) => item.id !== place.id), place]);
                select(place.id);
              }, '북마크에 저장하지 못했어요. 다시 시도해주세요.')
            }
          />
        ))}
        {message || busy ? (
          <Text accessibilityLiveRegion="polite" style={styles.helper}>
            {busy ? '처리 중…' : message}
          </Text>
        ) : null}
      </BottomSheet>
    </>
  );
}
