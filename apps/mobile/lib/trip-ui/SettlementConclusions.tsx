import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { theme } from '../design';
import type { SettlementDetailCurrencySectionViewModel } from '../trips/settlement';
import { selectSettlementEvidence, type SettlementEvidence } from '../trips/settlement-evidence';
import { BottomSheet } from './BottomSheet';
import { V3_SECTION_GAP, V3Card, V3ListRow, V3SectionHeader } from './SecondaryScreenRows';

type Selection = { title: string; description: string; ids: (string | null)[] };

export function SettlementConclusions({
  currency,
  people,
  transfers,
  receipts,
}: {
  currency: string;
  people: SettlementDetailCurrencySectionViewModel['balanceRows'];
  transfers: SettlementDetailCurrencySectionViewModel['transferRows'];
  receipts: SettlementEvidence[] | null;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const evidence = selection && receipts ? selectSettlementEvidence(receipts, selection.ids) : [];
  return (
    <>
      {transfers.length > 0 ? (
        <View style={styles.section}>
          <V3SectionHeader title="송금 안내" />
          <V3Card>
            {transfers.map((row, index) => {
              const title = `${row.fromName} → ${row.toName}`;
              const description = `${row.fromName}님이 ${row.toName}님에게 ${row.amountLabel} 보내요.`;
              return (
                <V3ListRow
                  key={index}
                  label={title}
                  trailing={row.amountLabel}
                  trailingTone="strong"
                  accessibilityLabel={description}
                  accessibilityHint="두 사람의 정산에 반영된 공동 지출을 봅니다."
                  disclosure="navigate"
                  onPress={() =>
                    setSelection({
                      title,
                      description: `${description} 두 사람의 전체 차액을 기준으로 정한 금액이에요.`,
                      ids: [row.fromId, row.toId],
                    })
                  }
                />
              );
            })}
          </V3Card>
        </View>
      ) : null}
      {people.length > 0 ? (
        <View style={styles.section}>
          <V3SectionHeader title="개인별 내역" />
          <V3Card>
            {people.map((row, index) => {
              const name = row.statusLabel ? `${row.displayName} · ${row.statusLabel}` : row.displayName;
              const net = `${row.netLabel} ${row.netAmountLabel}`;
              const basis = `결제 ${row.paidAmountLabel} − 부담 ${row.shareAmountLabel}`;
              return (
                <V3ListRow
                  key={row.participantId ?? index}
                  label={name}
                  caption={basis}
                  trailing={net}
                  trailingTone="strong"
                  disclosure="navigate"
                  accessibilityLabel={`${name}, ${net}, ${basis}`}
                  accessibilityHint="결제와 부담에 반영된 공동 지출을 봅니다."
                  onPress={() =>
                    setSelection({
                      title: name,
                      description: `${basis} = ${row.netAmountLabel} (${row.netLabel})`,
                      ids: [row.participantId],
                    })
                  }
                />
              );
            })}
          </V3Card>
        </View>
      ) : null}
      {selection ? (
        <BottomSheet flat onClose={() => setSelection(null)} presentation="detail" scrollable visible>
          <View style={styles.sheet}>
            <Text accessibilityRole="header" style={styles.title}>
              {selection.title} · 계산 근거
            </Text>
            <Text style={styles.text}>
              {currency} · {selection.description}
            </Text>
            {receipts === null ? (
              <Text style={styles.text}>지출 내역을 불러오지 못했어요.</Text>
            ) : (
              <>
                {selection.ids.includes(null) ? (
                  <Text style={styles.text}>참여자 정보가 남아 있지 않은 지출은 연결할 수 없어요.</Text>
                ) : null}
                {evidence.length === 0 ? <Text style={styles.text}>연결된 공동 지출이 없어요.</Text> : null}
                {evidence.map((item) => (
                  <View key={item.id} style={styles.expense}>
                    <Text style={styles.amount}>
                      {item.title} · {item.amountLabel}
                    </Text>
                    <Text style={styles.text}>{item.payerName} 결제</Text>
                    {item.shareRows.map((split, index) => (
                      <Text key={index} style={styles.text}>
                        {split.displayName} 부담 · {split.amountLabel}
                      </Text>
                    ))}
                  </View>
                ))}
              </>
            )}
          </View>
        </BottomSheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: V3_SECTION_GAP },
  sheet: { gap: theme.space[3], paddingTop: theme.space[5] },
  title: {
    color: theme.color.v3.ink,
    fontFamily: theme.font.family.display,
    fontSize: theme.font.size.subhead,
    paddingRight: 44,
  },
  text: { color: theme.color.v3.muted, fontFamily: theme.font.family.regular, fontSize: theme.font.size.body },
  expense: { gap: theme.space[1], paddingVertical: theme.space[2] },
  amount: { color: theme.color.v3.ink, fontFamily: theme.font.family.bold, fontSize: theme.font.size.body },
});
