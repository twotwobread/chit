import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';

import { theme, InlineAction } from '../design';
import { ledgerSettlementColors } from '../design/ledger-settlement-colors';
import { findPersonalSettlementCopy, type PersonalSettlementCopyViewModel } from '../trips/personal-settlement-copy';
import { V3Button, V3Card } from './SecondaryScreenRows';

const v3 = theme.color.v3;
const lc = ledgerSettlementColors;

/**
 * Per-person settlement copy. Selecting a person only previews the exact text; the clipboard
 * is written solely by the explicit copy button. Nothing is sent anywhere automatically.
 * The parent remounts this component on every settlement reload so selection never goes stale.
 */
export function PersonalSettlementCopy({
  disabled,
  viewModel,
}: {
  disabled: boolean;
  viewModel: PersonalSettlementCopyViewModel;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState<{ message: string; ok: boolean } | null>(null);
  const [detailed, setDetailed] = useState(false);
  const selected = disabled ? null : findPersonalSettlementCopy(viewModel, selectedId);
  const preview = detailed && selected?.detailMessage ? selected.detailMessage : selected?.message;
  // Feedback only applies to the text currently previewed; any change makes it stale.
  const feedback = copied && selected && copied.message === preview ? copied : null;
  const copyDisabled = disabled || !selected;

  if (viewModel.participants.length === 0) return null;

  const select = (participantId: string) => {
    if (disabled) return;
    setDetailed(false);
    setCopied(null);
    setSelectedId((current) => (current === participantId ? null : participantId));
  };

  const copy = async () => {
    if (copyDisabled || !preview) return;
    const message = preview;
    try {
      setCopied({ message, ok: await Clipboard.setStringAsync(message) });
    } catch {
      setCopied({ message, ok: false });
    }
  };

  return (
    <View style={styles.root}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        개인별 정산 복사
      </Text>
      <Text style={styles.helper}>
        {disabled ? '내역 확인을 체크하면 사람별 안내를 복사할 수 있어요.' : '본인과 관련된 송금만 담아요.'}
      </Text>
      <View accessibilityRole="radiogroup" style={styles.tags}>
        {viewModel.participants.map((participant) => {
          const checked = !disabled && participant.participantId === selected?.participantId;
          return (
            <Pressable
              accessibilityLabel={`${participant.label}님 정산 미리보기`}
              accessibilityRole="radio"
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              key={participant.participantId}
              onPress={() => select(participant.participantId)}
              style={[styles.tag, checked ? styles.tagSelected : null, disabled ? styles.tagDisabled : null]}
            >
              <Text numberOfLines={1} style={[styles.tagLabel, checked ? styles.tagLabelSelected : null]}>
                {participant.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {selected?.detailMessage ? (
        <InlineAction
          label={detailed ? '계산 근거 빼기' : '본인 부담액과 결제액 포함'}
          onPress={() => {
            setCopied(null);
            setDetailed(!detailed);
          }}
        />
      ) : null}
      {selected ? (
        <V3Card style={styles.preview}>
          <Text accessibilityLabel={`복사될 내용: ${preview}`} selectable style={styles.previewText}>
            {preview}
          </Text>
        </V3Card>
      ) : null}
      <V3Button
        disabled={copyDisabled}
        label={selected ? `${selected.label}님 정산 복사` : '개인별 정산 복사'}
        onPress={() => void copy()}
        tone="plain"
      />
      {feedback ? (
        <Text accessibilityLiveRegion="polite" style={styles.feedback}>
          {feedback.ok ? '미리보기 내용을 복사했어요.' : '복사하지 못했어요. 다시 시도해 주세요.'}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  feedback: {
    color: v3.ink,
    fontFamily: theme.font.family.regular,
    fontSize: 13,
    marginTop: 4,
    textAlign: 'center',
  },
  helper: {
    color: v3.muted,
    fontFamily: theme.font.family.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  preview: {
    backgroundColor: lc.slip,
    borderRadius: 10,
    marginVertical: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  previewText: {
    color: v3.ink,
    fontFamily: theme.font.family.regular,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    lineHeight: 20,
  },
  root: {
    marginTop: 14,
  },
  sectionTitle: {
    color: v3.ink,
    fontFamily: theme.font.family.display,
    fontSize: 17,
    lineHeight: 21,
    marginBottom: 2,
  },
  tag: {
    backgroundColor: v3.section,
    borderRadius: 14,
    justifyContent: 'center',
    maxWidth: '100%',
    minHeight: 44,
    paddingHorizontal: 15,
  },
  tagDisabled: {
    opacity: 0.5,
  },
  tagLabel: {
    color: v3.muted,
    fontFamily: theme.font.family.bold,
    fontSize: 14,
    fontWeight: theme.font.weight.bold,
  },
  tagLabelSelected: {
    color: v3.button.onPrimary,
  },
  tagSelected: {
    backgroundColor: lc.tagSelected,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginVertical: 8,
  },
});
