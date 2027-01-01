import { useState } from 'react';
import { Text, View } from 'react-native';
import type { SupportedCurrency } from '@i-um/api-contract';
import { ChoiceChip, InlineAction, PrimaryButton, TextInputField, theme } from '../design';
import { lodgingDates, lodgingPreview, type Lodging, type Night } from '../trips/lodging';
import { formatMoney } from '../trips/quick-expense';
import type { ItemShareParticipant } from '../trips/item-shares';

export function LodgingSplit({
  initial,
  currency,
  participants,
  amountInput,
  disabled,
  apply,
}: {
  initial?: Lodging;
  currency: SupportedCurrency;
  participants: ItemShareParticipant[];
  amountInput: string;
  disabled: boolean;
  apply: (stay: Lodging, totals: Map<string, number>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [checkIn, setIn] = useState(initial?.checkIn ?? '');
  const [checkOut, setOut] = useState(initial?.checkOut ?? '');
  const [entries, setEntries] = useState<Record<string, Night>>(() =>
    Object.fromEntries(lodgingDates(checkIn, checkOut).map((date, i) => [date, initial!.nights[i]])),
  );
  const dates = lodgingDates(checkIn, checkOut);
  const active = new Set(participants.map((p) => p.participantId));
  const nights = dates.map((date) => ({
    priceInput: entries[date]?.priceInput ?? '',
    participantIds: entries[date]?.participantIds.filter((id) => active.has(id)) ?? [],
  }));
  const stay = { checkIn, checkOut, nights };
  const preview = open && lodgingPreview(stay, currency, amountInput, participants);
  const update = (date: string, night: Night) => setEntries((current) => ({ ...current, [date]: night }));
  return (
    <View style={{ gap: theme.space[2] }}>
      <InlineAction
        disabled={disabled}
        expanded={open}
        label={open ? '숙박비 접기' : '밤별 숙박비 나누기'}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <>
          <TextInputField
            label="체크인"
            placeholder="YYYY-MM-DD"
            value={checkIn}
            onChangeText={setIn}
            disabled={disabled}
          />
          <TextInputField
            label="체크아웃"
            placeholder="YYYY-MM-DD"
            value={checkOut}
            onChangeText={setOut}
            disabled={disabled}
          />
          {dates.map((date, i) => {
            const night = nights[i];
            const ids = night.participantIds;
            return (
              <View key={date} style={{ gap: theme.space[2] }}>
                <TextInputField
                  label={date + ' 숙박 요금 (' + currency + ')'}
                  value={night.priceInput}
                  keyboardType="decimal-pad"
                  disabled={disabled}
                  onChangeText={(priceInput) => update(date, { ...night, priceInput })}
                />
                {i > 0 && (
                  <InlineAction
                    disabled={disabled}
                    label="직전 밤 부담자 복사"
                    onPress={() => update(date, { ...night, participantIds: nights[i - 1].participantIds })}
                  />
                )}
                {preview && preview.ok && (
                  <Text style={{ color: theme.color.textMuted }}>
                    {preview.lines[i].shares
                      .map((p) => p.displayName + ' ' + formatMoney(p.amountMinor, currency))
                      .join(' · ')}
                  </Text>
                )}
                {participants.map((p) => (
                  <ChoiceChip
                    key={p.participantId}
                    label={p.displayName}
                    selected={ids.includes(p.participantId)}
                    disabled={disabled}
                    onPress={() =>
                      update(date, {
                        ...night,
                        participantIds: ids.includes(p.participantId)
                          ? ids.filter((id) => id !== p.participantId)
                          : [...ids, p.participantId],
                      })
                    }
                  />
                ))}
              </View>
            );
          })}
          {preview && (
            <Text style={{ color: theme.color.textBody }}>
              {preview.ok
                ? participants
                    .map((p) => p.displayName + ' ' + formatMoney(preview.totals.get(p.participantId)!, currency))
                    .join(' · ')
                : preview.error}
            </Text>
          )}
          <PrimaryButton
            label="밤별 부담액 적용"
            disabled={disabled || !preview || !preview.ok}
            onPress={() => {
              if (preview && preview.ok) {
                apply(stay, preview.totals);
                setOpen(false);
              }
            }}
          />
        </>
      )}
    </View>
  );
}
