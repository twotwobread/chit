package trip

import "testing"

func TestTransferTransition(t *testing.T) {
	for _, state := range []string{"pending", "sent", "confirmed"} {
		for _, sender := range []bool{false, true} {
			for _, action := range []string{"sent", "confirmed"} {
				next, err := TransferTransition(state, sender, action)
				switch {
				case sender != (action == "sent"):
					if err != ErrForbidden {
						t.Fatalf("%s %v %s: %v", state, sender, action, err)
					}
				case state == "pending" && action == "confirmed":
					if err != ErrLedgerConflict {
						t.Fatal(err)
					}
				default:
					want := action
					if state == "confirmed" {
						want = state
					}
					if err != nil || next != want {
						t.Fatalf("%s -> %s: %s %v", state, action, next, err)
					}
				}
			}
		}
	}
}

func TestTransferTransitionRejectsUnknownValues(t *testing.T) {
	if _, err := TransferTransition("unknown", false, "confirmed"); err != ErrSettlementDataInconsistent {
		t.Fatal(err)
	}
	if _, err := TransferTransition("pending", true, "cancel"); err != ErrValidation {
		t.Fatal(err)
	}
}
