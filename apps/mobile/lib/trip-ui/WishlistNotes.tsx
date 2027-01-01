import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { getStoredAuthUser } from '../auth/client';
import { wishlistImportValue, wishlistNotes, type WishlistNote } from '../places/wishlist-notes';
import { V3Button, V3Card, V3SectionHeader } from './SecondaryScreenRows';
import { v3Text } from './V3Flat';

const addMessages = {
  added: '내 기기에만 저장했어요.',
  empty: '장소 이름이나 링크를 적어주세요.',
  duplicate: '이미 적어둔 곳이에요.',
  full: '메모가 가득 찼어요. 지운 뒤 다시 추가해주세요.',
} as const;

/**
 * Private 가고 싶은 곳 memo stored only on this device for the signed-in account.
 * `manage` adds/removes (마이페이지); `pick` lets a trip screen prefill its link input or copy text.
 */
export function WishlistNotes({ mode, onPickLink }: { mode: 'manage' | 'pick'; onPickLink?: (link: string) => void }) {
  const [user, setUser] = useState('');
  const [notes, setNotes] = useState<WishlistNote[]>([]);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const busy = useRef(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const { id } = await getStoredAuthUser();
      const saved = await wishlistNotes(AsyncStorage, id).list();
      if (live) {
        setUser(id);
        setNotes(saved);
      }
    })().catch(() => {
      if (live) setMessage('가고 싶은 곳 메모를 열지 못했어요.');
    });
    return () => {
      live = false;
    };
  }, []);
  const guarded = useCallback(
    async (fn: () => Promise<void>) => {
      if (!user || busy.current) return;
      busy.current = true;
      try {
        if ((await getStoredAuthUser()).id !== user) throw new Error();
        await fn();
      } catch {
        setMessage('메모를 저장하지 못했어요.');
      } finally {
        busy.current = false;
      }
    },
    [user],
  );
  const add = () =>
    guarded(async () => {
      const r = await wishlistNotes(AsyncStorage, user).add(
        draft,
        `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      );
      setNotes(r.notes);
      if (r.result === 'added') setDraft('');
      setMessage(addMessages[r.result]);
    });
  const remove = (id: string) =>
    guarded(async () => {
      setNotes(await wishlistNotes(AsyncStorage, user).remove(id));
      setMessage('메모를 지웠어요.');
    });
  const pick = (note: WishlistNote) =>
    guarded(async () => {
      const v = wishlistImportValue(note);
      if (v.kind === 'link' && onPickLink) {
        onPickLink(v.value);
        setMessage('링크를 가져오기 칸에 넣었어요. 확인 후 직접 저장하세요.');
      } else {
        if (!(await Clipboard.setStringAsync(v.value))) {
          setMessage('복사하지 못했어요.');
          return;
        }
        setMessage('복사했어요. 지도 검색에 붙여넣어 찾아보세요.');
      }
    });
  if (mode === 'pick' && user && !notes.length) return null;
  return (
    <View>
      <V3SectionHeader title="가고 싶은 곳 메모" />
      <V3Card>
        <Text style={v3Text.caption}>
          {mode === 'manage'
            ? '여행 전에 떠오른 장소나 링크를 적어두세요. 이 기기의 내 계정에만 저장되고 공유되지 않아요.'
            : '마이페이지에 적어둔 나만의 메모예요. 고르면 가져오기 칸에 넣거나 복사만 하고, 자동으로 공유하지 않아요.'}
        </Text>
        {mode === 'manage' ? (
          <>
            <TextInput
              accessibilityLabel="가고 싶은 곳 메모"
              autoCapitalize="none"
              maxLength={500}
              onChangeText={setDraft}
              onSubmitEditing={() => void add()}
              placeholder="예: 교토 말차 카페, 또는 지도 링크"
              value={draft}
            />
            <V3Button disabled={!user || !draft.trim()} label="메모 추가" onPress={() => void add()} tone="pale" />
          </>
        ) : null}
        {notes.map((n) => (
          <View key={n.id}>
            <Text style={v3Text.caption}>{n.text}</Text>
            {mode === 'manage' ? (
              <V3Button
                accessibilityLabel={`${n.text} 메모 지우기`}
                label="지우기"
                onPress={() => void remove(n.id)}
                tone="plain"
              />
            ) : (
              <V3Button
                accessibilityLabel={`${n.text} 메모 사용`}
                label={wishlistImportValue(n).kind === 'link' && onPickLink ? '링크 넣기' : '검색어 복사'}
                onPress={() => void pick(n)}
                tone="plain"
              />
            )}
          </View>
        ))}
        {message ? (
          <Text accessibilityLiveRegion="polite" style={v3Text.caption}>
            {message}
          </Text>
        ) : null}
      </V3Card>
    </View>
  );
}
