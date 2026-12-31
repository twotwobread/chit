package trip

import "testing"

func TestWalletPayment(t *testing.T) {
	personal, cash, card, key := "personal", "cash", "card", "retry"
	for _, c := range []struct {
		s, p, k *string
		ok      bool
		want    *string
	}{
		{nil, nil, nil, true, nil}, {nil, &card, nil, true, &card}, {&personal, nil, &key, true, &cash}, {&personal, &card, &key, false, nil}, {&personal, nil, nil, false, nil},
	} {
		got, err := walletPayment(c.s, c.p, c.k)
		if (err == nil) != c.ok || (got == nil) != (c.want == nil) || got != nil && *got != *c.want {
			t.Fatalf("got %v %v", got, err)
		}
	}
}
