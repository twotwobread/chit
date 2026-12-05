import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import type { MeetingListItem } from '@i-um/api-contract';
import { listMeetings } from '../trips/meeting-api';
import { SettingRow, SettingsList } from './AccountRows';
export function SavedMeetingsSection() {
  const [items, setItems] = useState<MeetingListItem[] | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async (active: () => boolean) => {
    try {
      const r = await listMeetings();
      if (active()) {
        setItems(r.meetings.filter((m) => m.visibility === 'saved'));
        setError(false);
      }
    } catch {
      if (active()) setError(true);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void load(() => active);
      return () => {
        active = false;
      };
    }, [load]),
  );
  return (
    <SettingsList title="내 모임">
      {error ? (
        <SettingRow first label="모임 다시 불러오기" onPress={() => void load(() => true)} />
      ) : items?.length ? (
        items.map((meeting, i) => (
          <SettingRow
            key={meeting.id}
            first={!i}
            label={meeting.name}
            onPress={() => router.push(`/meetings/${meeting.id}`)}
          />
        ))
      ) : (
        <SettingRow first label={items ? '저장된 모임이 없어요.' : '모임을 불러오는 중…'} disabled />
      )}
    </SettingsList>
  );
}
