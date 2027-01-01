import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import type { TripPlaceBookmark } from '@i-um/api-contract';
import { SecondaryButton, PrimaryButton, SectionCard } from '../../../lib/design';
import { TripScreen } from '../../../lib/trip-ui/TripScreenScaffold';
import {
  createGooglePlaceScheduleItem,
  getGooglePlaceDetails,
  searchGooglePlaces,
  listTripPlaceBookmarks,
  createGoogleTripPlaceBookmark,
} from '../../../lib/places/client';
import { takeoutPlaces, mapHint, type PlaceHint } from '../../../lib/places/import-list';
import { useTripShellState } from '../../../lib/trips/trip-shell-context';
import { WishlistNotes } from '../../../lib/trip-ui/WishlistNotes';
import { BookmarkDayBatch } from '../../../lib/trip-ui/BookmarkDayBatch';

type Match = { id: string; name: string; address: string };
type Entry = { hint: PlaceHint; matches: Match[]; selected: string | null };
export default function Bookmarks() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const shell = useTripShellState();
  const day = shell?.status === 'success' ? shell.detail.days[0]?.id : null;
  const [marks, setMarks] = useState<TripPlaceBookmark[]>([]);
  const [link, setLink] = useState('');
  const [choose, setChoose] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [message, setMessage] = useState('');
  const [singleBusy, setBusy] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const busy = singleBusy || batchBusy;
  const active = useRef(true);
  const lock = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const reload = useCallback(async () => {
    const r = await listTripPlaceBookmarks(tripId);
    if (active.current) setMarks(r.bookmarks);
  }, [tripId]);
  useFocusEffect(
    useCallback(() => {
      void reload().catch(() => setMessage('가고 싶은 곳을 불러오지 못했어요.'));
    }, [reload]),
  );
  const known = new Set(marks.flatMap((m) => (m.place.routablePlace ? [m.place.routablePlace.googlePlaceId] : [])));
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      if (active.current)
        setMessage(
          e instanceof Error && !(e instanceof TypeError) && e.message.length < 120
            ? e.message
            : '가져오지 못했어요. 다시 시도해주세요.',
        );
    } finally {
      lock.current = false;
      if (active.current) setBusy(false);
    }
  };
  async function preview(hints: PlaceHint[]) {
    if (!day) throw new Error('여행 일정이 준비된 후 다시 시도해주세요.');
    const rows: Entry[] = [];
    setEntries([]);
    for (const hint of hints) {
      if (!active.current) return;
      let matches: Match[] = [];
      try {
        if (hint.id) {
          const p = await getGooglePlaceDetails(tripId, day, hint.id);
          matches = [{ id: p.googlePlaceId, name: p.displayName || hint.name, address: p.formattedAddress || '' }];
        } else {
          const r = await searchGooglePlaces(tripId, day, hint.name, 3);
          matches = r.results.map((p) => ({ id: p.googlePlaceId, name: p.displayName, address: p.formattedAddress }));
        }
      } catch {
        matches = [];
      }
      const exact = matches.filter((m) => hint.id === m.id || m.name.trim() === hint.name.trim());
      rows.push({ hint, matches, selected: exact.length === 1 ? exact[0].id : null });
      setMessage(`${rows.length}/${hints.length}곳 확인 중`);
    }
    if (active.current) {
      setEntries(rows);
      setMessage('지점과 주소를 확인한 뒤 선택한 장소만 저장하세요.');
    }
  }
  const single = () =>
    run(async () => {
      const raw = link.match(/https:\/\/[^\s]+/)?.[0];
      if (!raw) throw new Error('장소 공유 링크를 붙여넣어주세요.');
      let url = new URL(raw);
      if (url.hostname === 'maps.app.goo.gl') {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(url.href, { method: 'HEAD', signal: controller.signal });
          url = new URL(res.url);
        } finally {
          clearTimeout(timer);
        }
      }
      await preview([mapHint(url.href)]);
    });
  const file = () =>
    run(async () => {
      const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (r.canceled) return;
      const a = r.assets[0];
      const f = new File(a.uri);
      if ((a.size ?? f.size) > 2_000_000) throw new Error('2MB 이하의 저장 목록 CSV를 선택해주세요.');
      await preview(takeoutPlaces(await f.text()));
    });
  const selected = [...new Set(entries.flatMap((e) => (e.selected && !known.has(e.selected) ? [e.selected] : [])))];
  const save = () =>
    run(async () => {
      let count = 0;
      try {
        for (const id of selected) {
          if (!active.current) return;
          await createGoogleTripPlaceBookmark(tripId, { googlePlaceId: id });
          count++;
        }
      } finally {
        await reload();
      }
      setEntries([]);
      setMessage(`${count}곳을 이 여행의 가고 싶은 곳으로 저장했어요.`);
    });
  return (
    <TripScreen>
      <SectionCard
        title="가고 싶은 곳"
        helper="이 여행의 멤버가 함께 보는 가고 싶은 곳이에요. 일정 추가에서 날짜를 정할 수 있어요."
      >
        {marks.map((m) => (
          <View key={m.id}>
            <Text>
              {m.place.name} · {m.place.address}
            </Text>
            {m.place.routablePlace ? (
              <SecondaryButton
                disabled={busy}
                label="일정에 추가"
                onPress={() => setChoose(choose === m.id ? null : m.id)}
              />
            ) : null}
            {choose === m.id && shell?.status === 'success'
              ? shell.detail.days.map((d) => (
                  <SecondaryButton
                    disabled={busy}
                    key={d.id}
                    label={`${d.date}에 추가`}
                    onPress={() =>
                      void run(async () => {
                        await createGooglePlaceScheduleItem(
                          tripId,
                          d.id,
                          m.place.routablePlace!.googlePlaceId,
                          false,
                          m.place.name,
                        );
                        setChoose(null);
                        setMessage(`${d.date} 일정에 추가했어요.`);
                      })
                    }
                  />
                ))
              : null}
          </View>
        ))}
      </SectionCard>
      {shell?.status === 'success' ? (
        <BookmarkDayBatch
          key={tripId}
          onBusy={setBatchBusy}
          tripId={tripId}
          days={shell.detail.days}
          bookmarks={marks}
          disabled={singleBusy}
        />
      ) : null}
      <SectionCard
        title="장소 가져오기"
        helper="Google 지도에서 복사한 장소 링크 또는 Google Takeout에서 내보낸 저장 목록 CSV를 사용하세요."
      >
        <TextInput
          accessibilityLabel="Google 지도 장소 링크"
          placeholder="Google 지도 장소 링크"
          value={link}
          onChangeText={setLink}
          autoCapitalize="none"
        />
        <SecondaryButton disabled={busy || !day || !link.trim()} label="장소 한 곳 확인" onPress={single} />
        <SecondaryButton disabled={busy || !day} label="목록 파일 가져오기" onPress={file} />
      </SectionCard>
      <WishlistNotes mode="pick" onPickLink={setLink} />
      {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
      {entries.map((e, i) => (
        <View key={i}>
          <Text>{e.hint.name}</Text>
          {!e.matches.length ? (
            <Text>일치하는 장소를 확인하지 못했어요.</Text>
          ) : (
            e.matches.map((m) => (
              <SecondaryButton
                key={m.id}
                disabled={busy || known.has(m.id)}
                label={`${known.has(m.id) ? '이미 찜함' : e.selected === m.id ? '선택됨' : '선택'} · ${m.name} · ${m.address}`}
                onPress={() =>
                  setEntries((old) =>
                    old.map((row, j) => (j === i ? { ...row, selected: row.selected === m.id ? null : m.id } : row)),
                  )
                }
              />
            ))
          )}
        </View>
      ))}
      {entries.length > 0 ? (
        <PrimaryButton label={`선택한 ${selected.length}곳 저장`} disabled={busy || !selected.length} onPress={save} />
      ) : null}
    </TripScreen>
  );
}
