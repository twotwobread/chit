import { PaymentMethodPicker } from './PaymentMethodPicker';
import { isZeroDecimalCurrency } from '../trips/currencies';
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { type PaymentMethod, type SupportedCurrency } from '@i-um/api-contract';

import { Card, FormField, PrimaryButton, SecondaryButton, TextInputField, theme } from '../design';
import { type ExpenseCategory } from './expense-category-markers';
import {
  buildUpdateExpenseRequest,
  type ExpenseEditFormErrors,
  type ExpenseEditViewModel,
} from '../trips/expense-edit';
import {
  buildExpensePaymentSplitSummaryLabel,
  settlementStatusSummaryDetail,
  settlementStatusSummaryLabel,
  type QuickExpenseManualSplitInput,
  type QuickExpenseSplitPolicy,
} from '../trips/quick-expense';
import {
  ExpenseCategorySelector,
  ExpenseCurrencySelector,
  ExpenseFormScheduleSelector,
  ExpenseFormSummaryActionRow,
  ExpensePaymentSplitSheet,
  ExpenseSettlementOptionSheet,
} from './ExpenseFormSharedParts';
import { styles } from './ExpenseEditScreenStyles';

export type ExpenseEditFormSubmitStateInput = {
  amountInput: string;
  deleting: boolean;
  expenseCategory: ExpenseCategory;
  includeInSettlement: boolean;
  manualSplitInputs: QuickExpenseManualSplitInput[];
  memoInput: string;
  saving: boolean;
  splitPolicy: QuickExpenseSplitPolicy;
  titleInput: string;
  viewModel: ExpenseEditViewModel;
};

export function buildExpenseEditFormSubmitState({
  amountInput,
  deleting,
  expenseCategory,
  includeInSettlement,
  manualSplitInputs,
  memoInput,
  saving,
  splitPolicy,
  titleInput,
  viewModel,
}: ExpenseEditFormSubmitStateInput): { disabled: boolean } {
  const selectedPayerParticipantId = viewModel.payerOptions.find((option) => option.selected)?.participantId ?? null;
  const selectedScheduleItemId = viewModel.selectedItem?.itemId ?? null;
  const selectedSplitParticipantIds = viewModel.splitParticipantOptions
    .filter((option) => option.selected)
    .map((option) => option.participantId);
  const activeManualSplitInputs = manualSplitInputs.filter((input) =>
    selectedSplitParticipantIds.includes(input.participantId),
  );
  const saveValidation = buildUpdateExpenseRequest({
    amountInput,
    currency: viewModel.currency,
    expenseCategory,
    splitPolicy,
    participantIds: selectedSplitParticipantIds,
    manualSplitInputs: activeManualSplitInputs,
    scheduleItemId: selectedScheduleItemId,
    memoInput,
    payerParticipantId: selectedPayerParticipantId,
    titleInput,
    includeInSettlement,
  });

  return { disabled: !saveValidation.ok || saving || deleting };
}

export function ExpenseEditForm({
  amountInput,
  deleting,
  errors,
  expenseCategory,
  formMessage,
  includeInSettlement,
  memoInput,
  evidence,
  onAmountChange,
  onDelete,
  onMemoChange,
  onMemoFocus,
  onMemoLayout,
  onPayerChange,
  onCurrencyChange,
  paymentParts,
  mixedPayments,
  paymentMethod,
  onPaymentMethodChange,
  personalWallet,
  walletLinked,
  allowUnspecified,
  onExpenseCategoryChange,
  onSettlementIncludeChange,
  onClearTripDay,
  onPlaceChange,
  onSave,
  onSelectTripDay,
  onSplitPolicyChange,
  onTitleChange,
  onToggleSplitParticipant,
  onUpdateManualSplitInput,
  saving,
  showSaveAction = true,
  splitPolicy,
  titleInput,
  manualSplitInputs,
  viewModel,
}: {
  amountInput: string;
  deleting: boolean;
  errors: ExpenseEditFormErrors;
  expenseCategory: ExpenseCategory;
  formMessage: string | null;
  includeInSettlement: boolean;
  memoInput: string;
  evidence?: import('../trips/calculation').CalculationProps;
  onAmountChange: (value: string) => void;
  onDelete: () => void;
  onMemoChange: (value: string) => void;
  onMemoFocus?: () => void;
  onMemoLayout?: (layout: { height: number; y: number }) => void;
  onPayerChange: (value: string) => void;
  onCurrencyChange: (value: SupportedCurrency) => void;
  paymentParts?: React.ReactNode;
  mixedPayments?: boolean;
  paymentMethod?: PaymentMethod;
  onPaymentMethodChange: (value: PaymentMethod | undefined) => void;
  personalWallet: boolean;
  walletLinked: boolean;
  allowUnspecified: boolean;
  onExpenseCategoryChange: (value: ExpenseCategory) => void;
  onSettlementIncludeChange: (value: boolean) => void;
  onClearTripDay: () => void;
  onPlaceChange: (value: string | null) => void;
  onSave: () => void;
  onSelectTripDay: (tripDayId: string) => void;
  onSplitPolicyChange: (value: QuickExpenseSplitPolicy) => void;
  onTitleChange: (value: string) => void;
  onToggleSplitParticipant: (participantId: string) => void;
  onUpdateManualSplitInput: (participantId: string, amount: string) => void;
  saving: boolean;
  showSaveAction?: boolean;
  splitPolicy: QuickExpenseSplitPolicy;
  titleInput: string;
  manualSplitInputs: QuickExpenseManualSplitInput[];
  viewModel: ExpenseEditViewModel;
}) {
  const selectedPayerParticipantId = viewModel.payerOptions.find((option) => option.selected)?.participantId ?? null;
  const selectedScheduleItemId = viewModel.selectedItem?.itemId ?? null;
  const selectedSplitParticipantIds = viewModel.splitParticipantOptions
    .filter((option) => option.selected)
    .map((option) => option.participantId);
  const submitState = buildExpenseEditFormSubmitState({
    amountInput,
    deleting,
    expenseCategory,
    includeInSettlement,
    manualSplitInputs,
    memoInput,
    saving,
    splitPolicy,
    titleInput,
    viewModel,
  });
  const [activeSheet, setActiveSheet] = useState<'split' | 'settlement' | null>(null);
  const showDayTabs = viewModel.dayOptions.length > 0;
  const showAllScheduleContext = viewModel.selectedTripDayId === null && viewModel.dayOptions.length > 0;
  const paymentSplitSummary = buildExpensePaymentSplitSummaryLabel({
    payerParticipantId: selectedPayerParticipantId,
    participants: viewModel.splitParticipantOptions.map((option) => ({
      participantId: option.participantId,
      displayName: option.displayName,
    })),
    selectedParticipantIds: selectedSplitParticipantIds,
    splitPolicy,
  });
  const splitErrorMessage =
    errors.payer ?? errors.participants ?? viewModel.splitParticipantError ?? viewModel.splitPreviewMessage;
  const settlementSummary = settlementStatusSummaryLabel(includeInSettlement);
  const settlementDetail = settlementStatusSummaryDetail(includeInSettlement);

  return (
    <>
      <Card>
        <View style={styles.headerBlock}>
          <Text style={styles.sectionTitle}>{viewModel.dayLabel}</Text>
          <Text style={styles.message}>{viewModel.formattedDate}</Text>
        </View>

        {viewModel.showTitleField ? (
          <TextInputField
            disabled={saving || deleting}
            errorText={errors.title}
            label="지출명"
            onChangeText={onTitleChange}
            placeholder={viewModel.titlePlaceholder}
            value={titleInput}
          />
        ) : null}

        <FormField disabled={saving || deleting} errorText={errors.amount} label="금액" required>
          <TextInput
            accessibilityLabel="금액"
            editable={!saving && !deleting}
            keyboardType={isZeroDecimalCurrency(viewModel.currency) ? 'number-pad' : 'decimal-pad'}
            onChangeText={onAmountChange}
            placeholder={viewModel.amountLabel}
            placeholderTextColor={theme.color.textFaint}
            style={[styles.input, errors.amount ? styles.inputError : null]}
            value={amountInput}
          />
        </FormField>

        <ExpenseCurrencySelector
          currency={viewModel.currency}
          disabled={saving || deleting}
          onSelectCurrency={onCurrencyChange}
        />

        {walletLinked ? (
          <Text style={styles.message}>지갑에 연결된 현금 지출이에요. 금액을 바꾸면 잔액도 바뀌어요.</Text>
        ) : mixedPayments ? null : (
          <PaymentMethodPicker
            value={paymentMethod}
            onChange={onPaymentMethodChange}
            disabled={saving || deleting}
            allowUnspecified={allowUnspecified}
          />
        )}
        {paymentParts}
        <ExpenseCategorySelector
          disabled={saving || deleting}
          expenseCategory={expenseCategory}
          onSelectExpenseCategory={onExpenseCategoryChange}
        />

        <ExpenseFormSummaryActionRow
          disabled={saving || deleting}
          onPress={() => setActiveSheet('split')}
          title="결제/분할"
          value={paymentSplitSummary}
        />
        {splitErrorMessage ? <Text style={styles.validationText}>{splitErrorMessage}</Text> : null}

        <ExpenseFormScheduleSelector
          dayLabel="관련 여행일"
          dayOptions={viewModel.dayOptions}
          disabled={saving || deleting}
          emptyItemTitle="일정 선택 안 함"
          itemLabel="관련 일정"
          itemOptions={viewModel.itemOptions}
          onClearTripDay={onClearTripDay}
          onSelectItem={onPlaceChange}
          onSelectTripDay={onSelectTripDay}
          selectedItem={viewModel.selectedItem}
          selectedItemId={selectedScheduleItemId}
          selectedTripDayId={viewModel.selectedTripDayId}
          showAllScheduleContext={showAllScheduleContext}
          showClearDayOption
          showDayTabs={showDayTabs}
          showItemSelector={viewModel.showPlaceField}
        />

        <View onLayout={(event) => onMemoLayout?.(event.nativeEvent.layout)}>
          <TextInputField
            disabled={saving || deleting}
            errorText={errors.memo}
            inputStyle={styles.memoInput}
            label="메모"
            multiline
            onChangeText={onMemoChange}
            onFocus={onMemoFocus}
            placeholder="메모를 입력해주세요."
            value={memoInput}
          />
        </View>

        <ExpenseFormSummaryActionRow
          disabled={saving || deleting}
          helper={settlementDetail}
          onPress={() => setActiveSheet('settlement')}
          title="정산 옵션"
          value={settlementSummary}
        />

        {formMessage ? <Text style={styles.validationText}>{formMessage}</Text> : null}

        {showSaveAction ? (
          <View style={styles.actions}>
            <PrimaryButton
              disabled={submitState.disabled}
              label={viewModel.saveLabel}
              loading={saving}
              loadingLabel="저장 중..."
              onPress={onSave}
            />
          </View>
        ) : null}

        <View style={styles.destructiveSection}>
          <Text style={styles.destructiveTitle}>위험 작업</Text>
          <Text style={styles.destructiveHelper}>삭제하면 이 지출 내역을 되돌릴 수 없어요.</Text>
          <SecondaryButton
            disabled={saving || deleting}
            label={deleting ? '삭제 중...' : viewModel.deleteLabel}
            onPress={onDelete}
          />
        </View>
      </Card>

      <ExpensePaymentSplitSheet
        evidence={evidence}
        amountInput={amountInput}
        currency={viewModel.currency}
        disabled={saving || deleting}
        manualSplitInputs={manualSplitInputs}
        onClose={() => setActiveSheet(null)}
        onSelectPayer={onPayerChange}
        onSelectSplitPolicy={onSplitPolicyChange}
        onToggleSplitParticipant={onToggleSplitParticipant}
        onUpdateManualSplitInput={onUpdateManualSplitInput}
        participantError={errors.participants ?? viewModel.splitParticipantError}
        participants={viewModel.splitParticipantOptions}
        payerError={errors.payer}
        payerOptions={
          personalWallet ? viewModel.payerOptions.filter((option) => option.selected) : viewModel.payerOptions
        }
        splitPolicy={splitPolicy}
        splitPreviewMessage={viewModel.splitPreviewMessage}
        splitPreviewRows={viewModel.splitPreviewRows}
        visible={activeSheet === 'split'}
      />

      <ExpenseSettlementOptionSheet
        includeInSettlement={includeInSettlement}
        onClose={() => setActiveSheet(null)}
        onSelectIncludeInSettlement={onSettlementIncludeChange}
        visible={activeSheet === 'settlement'}
      />
    </>
  );
}
