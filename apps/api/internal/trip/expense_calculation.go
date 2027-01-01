package trip

import (
	"strings"
	"unicode/utf8"
)

// MaxExpenseCalculationLength bounds the private, opaque calculation text in characters.
const MaxExpenseCalculationLength = 24000

// normalizeExpenseCalculation validates the opaque calculation text without
// interpreting it. The server never uses it for settlement arithmetic.
// Blank values are treated as absent.
func normalizeExpenseCalculation(value *string) (*string, error) {
	if value == nil || strings.TrimSpace(*value) == "" {
		return nil, nil
	}
	if !utf8.ValidString(*value) || strings.ContainsRune(*value, 0) || utf8.RuneCountInString(*value) > MaxExpenseCalculationLength {
		return nil, ErrValidation
	}
	normalized := *value
	return &normalized, nil
}

// normalizeExpenseCalculationUpdate maps an update request to a repository intent:
// nil keeps the stored calculation unless arithmetic changes, "" clears it,
// and any other value replaces it (original author only).
func normalizeExpenseCalculationUpdate(value *string) (*string, error) {
	if value == nil {
		return nil, nil
	}
	normalized, err := normalizeExpenseCalculation(value)
	if err != nil {
		return nil, err
	}
	if normalized == nil {
		clear := ""
		return &clear, nil
	}
	return normalized, nil
}

// ExpenseArithmetic is the settlement-relevant shape of an expense. A stored
// calculation is discarded whenever this shape changes on update.
type ExpenseArithmetic struct {
	AmountMinor int64
	Currency    string
	Splits      []ExpenseArithmeticSplit
}

type ExpenseArithmeticSplit struct {
	ParticipantID string
	AmountMinor   int64
}

func (a ExpenseArithmetic) Changed(next ExpenseArithmetic) bool {
	if a.AmountMinor != next.AmountMinor || a.Currency != next.Currency || len(a.Splits) != len(next.Splits) {
		return true
	}
	// Participant display order can change without changing any obligation.
	amounts := make(map[ExpenseArithmeticSplit]int, len(a.Splits))
	for _, row := range a.Splits {
		amounts[row]++
	}
	for _, row := range next.Splits {
		amounts[row]--
		if amounts[row] < 0 {
			return true
		}
	}
	return false
}
