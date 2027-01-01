import type { DayExpenseListItem } from '@i-um/api-contract';
import { readAttachedProof } from './attached-proof';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import * as Picker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import { proofBands, proofPng, readProof } from '../trips/proof-image';
import { V3Button, V3Label } from './SecondaryScreenRows';

export function ProofCopy({ tripId, expenses }: { tripId: string; expenses: DayExpenseListItem[] }) {
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<ReturnType<typeof readProof>>();
  const [image, setImage] = useState('');
  const [bands, setBands] = useState<number[]>([]);
  const [result, setResult] = useState('');
  const [loaded, setLoaded] = useState('');
  const [status, setStatus] = useState('');
  async function pick(expenseId?: string) {
    setBusy(true);
    setStatus('');
    try {
      let pixels;
      if (expenseId) {
        pixels = await readAttachedProof(tripId, expenseId);
      } else {
        const response = await Picker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          base64: true,
          exif: false,
          quality: 0.85,
        });
        if (response.canceled) return;
        pixels = readProof(response.assets[0].base64 ?? '');
      }
      setImage(proofPng(pixels, []));
      setPhoto(pixels);
      setBands([]);
      setLoaded('');
      setResult('');
    } catch {
      setStatus('사진을 열 수 없어요. 다시 시도하거나 기기에서 작은 사진을 선택해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    if (!result || result !== loaded) return;
    try {
      await Clipboard.setImageAsync(result);
      setStatus('확인한 증빙 이미지를 복사했어요.');
    } catch {
      setStatus('이미지를 복사하지 못했어요.');
    }
  }
  return (
    <>
      {!photo &&
        expenses
          .filter((e) => e.receipt?.exists)
          .map((e) => (
            <V3Button
              key={e.id}
              disabled={busy}
              label={e.displayTitle + ' · 첨부 영수증 가리기'}
              tone="plain"
              onPress={() => void pick(e.id)}
            />
          ))}
      <V3Button disabled={busy} label="기기에서 가릴 증빙 사진 선택" tone="plain" onPress={() => void pick()} />
      {photo && !busy && (
        <>
          <V3Label>
            {result
              ? '복사할 이미지에서 민감한 내용이 모두 가려졌는지 확인하세요.'
              : '사진에서 가릴 줄을 누르세요. 다시 누르면 선택이 풀려요.'}
          </V3Label>
          <View style={{ width: '100%', aspectRatio: photo.width / photo.height }}>
            <Image
              style={StyleSheet.absoluteFill}
              resizeMode="stretch"
              source={{ uri: 'data:image/png;base64,' + (result || image) }}
              onLoad={() => setLoaded(result)}
              onError={() => {
                setLoaded('');
                setStatus('미리보기를 열지 못했어요.');
              }}
            />
            {!result &&
              Array.from({ length: proofBands }, (_, i) => (
                <Pressable
                  key={i}
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${i + 1}번째 줄 가리기`}
                  accessibilityState={{ checked: bands.includes(i) }}
                  style={{
                    flex: 1,
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    backgroundColor: bands.includes(i) ? 'black' : 'transparent',
                  }}
                  onPress={() =>
                    setBands((current) => (current.includes(i) ? current.filter((b) => b !== i) : [...current, i]))
                  }
                />
              ))}
          </View>
          {result ? (
            <>
              <V3Button
                label="가림 수정"
                tone="plain"
                onPress={() => {
                  setResult('');
                  setLoaded('');
                  setStatus('');
                }}
              />
              <V3Button label="확인한 이미지 복사" disabled={loaded !== result} onPress={() => void copy()} />
            </>
          ) : (
            <V3Button
              label="가린 결과 확인"
              disabled={!bands.length}
              onPress={() => {
                setLoaded('');
                setResult(proofPng(photo, bands));
              }}
            />
          )}
          <V3Button
            label="증빙 닫기"
            tone="plain"
            onPress={() => {
              setPhoto(undefined);
              setImage('');
              setResult('');
              setLoaded('');
              setStatus('');
            }}
          />
        </>
      )}
      {status ? <V3Label>{status}</V3Label> : null}
    </>
  );
}
