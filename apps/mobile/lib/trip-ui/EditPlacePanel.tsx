import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronDown, Clock, NotebookPen, Tag } from 'lucide-react-native';

import { Card, FormField, PrimaryButton, SecondaryButton, TextInputField, theme } from '../design';
import {
  buildDayItineraryEditPlaceSummary,
  buildDayItineraryEditSubmitState,
  type DayItineraryEditFormValues,
} from '../trips/day-itinerary-edit';
import {
  buildEditPlaceSheetRows,
  resolveEditPlaceSheetSection,
  type EditPlaceSheetRow,
  type EditPlaceSheetSection,
} from '../trips/edit-place-sheet';
import { manualPlaceTypeOptions } from '../trips/manual-place';
import { styles } from './DayItineraryEditorStyles';
import type { EditPlacePanelState } from './DayItineraryEditorTypes';
import { ScheduleTimeEditor } from './ScheduleTimeEditor';
import { PlaceTypeGlyph, type PlaceTypeKey } from './PlaceTypeIcon';
import { IconTile, iconTileColor, V3Label, V3Title, V3_ICON_SIZE, V3_SECTION_GAP } from './SecondaryScreenRows';
import { V3SheetRow } from './V3Flat';

type EditPlacePanelVariant = 'card' | 'sheet';

const sectionIcons: Record<EditPlaceSheetSection, typeof Tag> = { placeType: Tag, time: Clock, memo: NotebookPen };

/** v3 place edit: pick the item to change first, then only that input expands. */
export function EditPlacePanel({
  editState,
  onCancel,
  onSubmit,
  onUpdateValues,
  showActions = true,
  variant = 'card',
}: {
  editState: EditPlacePanelState;
  onCancel: () => void;
  onSubmit: () => void;
  onUpdateValues: (values: DayItineraryEditFormValues) => void;
  showActions?: boolean;
  variant?: EditPlacePanelVariant;
}) {
  const [openSection, setOpenSection] = useState<EditPlaceSheetSection | null>(null);
  const isSaving = editState.status === 'saving';
  const submitView = buildDayItineraryEditSubmitState(isSaving);
  const placeSummary = buildDayItineraryEditPlaceSummary(editState.item);
  const update = (patch: Partial<DayItineraryEditFormValues>) => onUpdateValues({ ...editState.values, ...patch });
  const expandedSection = resolveEditPlaceSheetSection(openSection, editState.errors);
  const toggle = (section: EditPlaceSheetSection) => setOpenSection(expandedSection === section ? null : section);

  const sectionBody: Record<EditPlaceSheetSection, ReactNode> = {
    placeType: (
      <FormField disabled={isSaving} errorText={editState.errors.placeType ?? undefined} label="장소 타입" required>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.compactChipList}>
          {manualPlaceTypeOptions.map((option) => {
            const selected = editState.values.placeType === option.value;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                disabled={isSaving}
                key={option.value}
                onPress={() => update({ placeType: option.value })}
                style={[styles.chip, styles.chipCompact, selected ? styles.chipSelected : null]}
              >
                <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </FormField>
    ),
    time: (
      <ScheduleTimeEditor
        defaultStartTime={editState.defaultStartTime ?? undefined}
        disabled={isSaving}
        endTimeError={editState.errors.endTime}
        onChange={update}
        startTimeError={editState.errors.startTime}
        values={editState.values}
      />
    ),
    memo: (
      <TextInputField
        disabled={isSaving}
        errorText={editState.errors.memo ?? undefined}
        inputStyle={styles.addressInput}
        label="메모"
        multiline
        onChangeText={(memo) => update({ memo })}
        placeholder="선택 입력"
        value={editState.values.memo}
      />
    ),
  };

  const content = (
    <>
      <View style={localStyles.heading}>
        {placeSummary.address ? (
          <View accessible accessibilityLabel={`주소 ${placeSummary.address}`}>
            <V3Label>{placeSummary.address}</V3Label>
          </View>
        ) : null}
        <View accessible accessibilityLabel={`장소명 ${placeSummary.placeName}`} accessibilityRole="header">
          <V3Title>{placeSummary.placeName}</V3Title>
        </View>
      </View>

      <View>
        {buildEditPlaceSheetRows(editState.values).map((row) => (
          <SectionRow
            disabled={isSaving}
            expanded={expandedSection === row.key}
            icon={
              row.key === 'placeType' ? (
                <PlaceTypeGlyph tone={row.tone} type={(editState.values.placeType || 'etc') as PlaceTypeKey} />
              ) : undefined
            }
            key={row.key}
            onPress={() => toggle(row.key)}
            row={row}
          >
            {sectionBody[row.key]}
          </SectionRow>
        ))}
      </View>

      {editState.errors.form ? <Text style={styles.fieldError}>{editState.errors.form}</Text> : null}

      {editState.error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorTitle}>{editState.error.title}</Text>
          <Text style={styles.message}>{editState.error.helper}</Text>
        </View>
      ) : null}

      {showActions ? (
        <View style={variant === 'sheet' ? styles.sheetActionRow : styles.actionGroup}>
          <PrimaryButton
            disabled={submitView.disabled}
            label={isSaving ? submitView.label : '저장하기'}
            loading={isSaving}
            loadingLabel={submitView.label}
            onPress={onSubmit}
            style={variant === 'sheet' ? styles.sheetActionButton : null}
          />
          <SecondaryButton
            disabled={isSaving}
            label="취소"
            onPress={onCancel}
            style={variant === 'sheet' ? styles.sheetActionButton : null}
          />
        </View>
      ) : null}
    </>
  );

  return variant === 'sheet' ? <View style={styles.sheetFormBody}>{content}</View> : <Card>{content}</Card>;
}

function SectionRow({
  children,
  disabled,
  expanded,
  icon,
  onPress,
  row,
}: {
  children: ReactNode;
  disabled: boolean;
  expanded: boolean;
  icon?: ReactNode;
  onPress: () => void;
  row: EditPlaceSheetRow;
}) {
  const Icon = sectionIcons[row.key];
  const valueStyle = row.placeholder
    ? localStyles.valueMuted
    : row.key === 'placeType'
      ? localStyles.valueAccent
      : localStyles.valueStrong;
  return (
    <View>
      <V3SheetRow
        accessibilityHint={expanded ? '눌러서 접어요.' : '눌러서 이 항목만 수정해요.'}
        accessibilityLabel={`${row.label} ${row.value}`}
        disabled={disabled}
        expanded={expanded}
        icon={
          <IconTile tone={row.tone}>
            {icon ?? <Icon color={iconTileColor(row.tone)} size={V3_ICON_SIZE} strokeWidth={2} />}
          </IconTile>
        }
        label={row.label}
        onPress={onPress}
        trailing={
          <View style={localStyles.trailing}>
            <Text numberOfLines={1} style={[localStyles.value, valueStyle]}>
              {row.value}
            </Text>
            {expanded ? (
              <ChevronDown color={theme.color.v3.chevron} size={16} strokeWidth={2.2} />
            ) : (
              <Text style={[localStyles.value, valueStyle]}>　›</Text>
            )}
          </View>
        }
      />
      {expanded ? <View style={localStyles.sectionBody}>{children}</View> : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  // V3Label/V3Title assume the shared 12dp stack gap (label→title 3dp, title→rows 20dp).
  heading: { gap: V3_SECTION_GAP },
  sectionBody: { gap: theme.space[3], paddingBottom: theme.space[4] },
  trailing: { alignItems: 'center', flexDirection: 'row', flexShrink: 1, maxWidth: '45%' },
  value: { fontSize: 14, lineHeight: 20 },
  valueAccent: { color: theme.color.v3.accent, fontFamily: theme.font.family.bold, fontWeight: theme.font.weight.bold },
  valueMuted: { color: theme.color.v3.muted, fontFamily: theme.font.family.regular },
  valueStrong: { color: theme.color.v3.ink, fontFamily: theme.font.family.bold, fontWeight: theme.font.weight.bold },
});
