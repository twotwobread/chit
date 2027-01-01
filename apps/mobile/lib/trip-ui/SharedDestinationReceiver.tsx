import { useEffect, useRef, useState } from 'react';
import { DeviceEventEmitter, Linking, Modal, Platform, ScrollView, Text, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useShareIntent } from 'expo-share-intent';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PlacesService, type ScheduleItem, type TripListItem } from '@i-um/api-contract';
import { getStoredAuthUser, runAuthenticatedRequest } from '../auth/client';
import { parseSharedDestination } from '../places/shared-destination';
import { wishlistNotes } from '../places/wishlist-notes';
import { getTripDetail, listMyTrips } from '../trips/trip-api';
import { listTripScheduleItems, updateScheduleItem } from '../trips/itinerary-api';
import { openTodayNavigationDestination } from '../trips/today-navigation';
import { V3Button, V3SectionHeader } from './SecondaryScreenRows';

export function SharedDestinationReceiver() {
  const { shareIntent, hasShareIntent, resetShareIntent } = useShareIntent({
    disabled: Platform.OS === 'web' || Constants.executionEnvironment === 'storeClient',
    resetOnBackground: false,
  });
  if (!hasShareIntent) return null;
  const text = shareIntent.text || shareIntent.webUrl || '';
  const input = shareIntent.webUrl && !text.includes(shareIntent.webUrl) ? text + '\n' + shareIntent.webUrl : text;
  return (
    <SharedDestinationForm key={input} input={input} title={shareIntent.meta?.title} close={() => resetShareIntent()} />
  );
}

type Target = { day: string; date: string; item: ScheduleItem };
function SharedDestinationForm({ input, title, close }: { input: string; title?: string; close: () => void }) {
  const parsed = parseSharedDestination(input, title);
  const [name, setName] = useState(parsed.name);
  const [useLink, setUseLink] = useState(true);
  const [address, setAddress] = useState('');
  const [trips, setTrips] = useState<TripListItem[]>([]);
  const [trip, setTrip] = useState<TripListItem>();
  const [targets, setTargets] = useState<Target[]>([]);
  const [target, setTarget] = useState<Target>();
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const owner = useRef('');
  useEffect(() => {
    let live = true;
    (async () => {
      const user = await getStoredAuthUser();
      if (!live) return;
      owner.current = user.id;
      const result = await listMyTrips();
      if (live) setTrips(result.trips);
    })().catch(() => {
      if (live) setMessage('로그인 상태와 여행 목록을 확인해 주세요.');
    });
    return () => {
      live = false;
    };
  }, []);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      if (!owner.current || (await getStoredAuthUser()).id !== owner.current) throw Error();
      await action();
    } catch {
      setMessage('저장 상태와 중복 여부를 확인해 주세요. 여행을 다시 선택하거나 장소를 직접 입력할 수 있어요.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function choose(t: TripListItem) {
    void run(async () => {
      setTrip(t);
      setTargets([]);
      setTarget(undefined);
      const [schedule, detail] = await Promise.all([listTripScheduleItems(t.id), getTripDetail(t.id)]);
      setTargets(
        schedule.days.flatMap((d) =>
          d.scheduleItems
            .filter((i) => !i.arrivedAt && !i.skippedAt && !i.isLodging)
            .map((item) => ({
              day: d.tripDayId,
              date: detail.days.find((x) => x.id === d.tripDayId)?.date ?? '',
              item,
            })),
        ),
      );
    });
  }
  const request = { name: name.trim(), address: address.trim() || name.trim() };
  return (
    <Modal
      visible
      onRequestClose={() => {
        if (!lock.current) close();
      }}
    >
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 12 }}>
          <V3SectionHeader title={done ? '장소 저장 완료' : '공유한 장소 확인'} />
          {!done && (
            <>
              <Text numberOfLines={3}>{input}</Text>
              <Text>
                {parsed.name
                  ? '지도에 표시된 장소를 확인하세요.'
                  : '링크에서 장소를 확인할 수 없어요. 장소 이름을 직접 입력하세요.'}
              </Text>
              {useLink && parsed.link ? (
                <V3Button
                  disabled={busy}
                  tone="plain"
                  label="링크 없이 직접 입력"
                  onPress={() => {
                    setUseLink(false);
                    setName('');
                    setAddress('');
                    setMessage('장소 이름과 주소를 직접 입력하세요.');
                  }}
                />
              ) : null}
              <TextInput
                editable={!busy}
                accessibilityLabel="장소 이름"
                placeholder="장소 이름"
                value={name}
                onChangeText={setName}
                maxLength={120}
              />
              <TextInput
                editable={!busy}
                accessibilityLabel="주소"
                placeholder="주소 또는 지점명 (선택)"
                value={address}
                onChangeText={setAddress}
                maxLength={300}
              />
              <V3Button
                disabled={busy || !(name.trim() || (useLink && parsed.link))}
                label="내 기기에 개인 메모 저장"
                onPress={() =>
                  void run(async () => {
                    const memo = [name.trim(), address.trim(), useLink ? parsed.link : ''].filter(Boolean).join(' ');
                    if (memo.length > 500) {
                      setMessage(
                        '메모는 500자까지 저장할 수 있어요. 링크 없이 직접 입력하거나 이름과 주소를 줄여 주세요.',
                      );
                      return;
                    }
                    const result = await wishlistNotes(AsyncStorage, owner.current).add(memo, String(Date.now()));
                    if (result.result !== 'added') {
                      setMessage(
                        result.result === 'duplicate'
                          ? '이미 저장한 메모예요. 이름이나 주소를 확인해 주세요.'
                          : '메모를 추가할 공간을 확인해 주세요.',
                      );
                      return;
                    }
                    setDone(true);
                  })
                }
              />
              <V3SectionHeader title="여행 선택" />
              {trips.map((t) => (
                <V3Button
                  key={t.id}
                  disabled={busy}
                  label={t.name + ' · ' + t.startDate}
                  tone={trip?.id === t.id ? 'primary' : 'pale'}
                  onPress={() => choose(t)}
                />
              ))}
              {trip && (
                <>
                  <V3Button
                    disabled={busy || !request.name}
                    label={trip.name + '에 여행 후보 저장'}
                    onPress={() =>
                      void run(async () => {
                        await runAuthenticatedRequest(() =>
                          PlacesService.createManualTripPlaceBookmark(trip.id, request),
                        );
                        setDone(true);
                      })
                    }
                  />
                  <V3SectionHeader title="교체할 미방문 일정" />
                  {targets.map((t) => (
                    <V3Button
                      key={t.item.id}
                      disabled={busy}
                      tone={t === target ? 'primary' : 'pale'}
                      label={t.date + ' · ' + t.item.itemOrder + ' · ' + t.item.place.name}
                      onPress={() => setTarget(t)}
                    />
                  ))}
                  {target && (
                    <V3Button
                      disabled={busy || !request.name}
                      label={target.item.place.name + ' → ' + request.name + ' 교체 확인'}
                      onPress={() =>
                        void run(async () => {
                          await updateScheduleItem(trip.id, target.day, target.item.id, {
                            ...request,
                            placeType: 'etc',
                            sharedLink: useLink ? parsed.link || undefined : undefined,
                            replaceDestinationVersion: target.item.version,
                          });
                          setDone(true);
                          setReplaced(true);
                          DeviceEventEmitter.emit('chit.destinationReplaced', trip.id);
                        })
                      }
                    />
                  )}
                </>
              )}
            </>
          )}
          {replaced && (
            <V3Button
              label={name + ' 길찾기'}
              onPress={() =>
                void openTodayNavigationDestination({
                  destination: { placeName: name, address },
                  platform: Platform.OS,
                  launcher: Linking,
                }).then((r) => {
                  if (r.status === 'failed') setMessage(r.message);
                })
              }
            />
          )}
          <Text accessibilityLiveRegion="polite">{message}</Text>
          <V3Button label={done ? '닫기' : '취소'} tone="plain" disabled={busy} onPress={close} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
