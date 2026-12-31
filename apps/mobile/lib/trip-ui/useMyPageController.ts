import { useCallback, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { AuthMeResponse, TripListItem } from '@i-um/api-contract';
import { initialLegalLinkOpenState, openLegalLink, type LegalLinkId, type LegalLinkOpenState } from '../app-info/legal';
import { getMeWithRefresh } from '../auth/client';
import { isMobileAuthSessionError } from '../auth/errors';
import { clearStoredSession, readStoredSession } from '../auth/session';
import { listMyTrips } from '../trips/trip-api';

type MyPageState =
  | { status: 'loading' }
  | { status: 'ready'; me: AuthMeResponse }
  | { status: 'needsLogin'; message?: string }
  | { status: 'error' };
export type TripListState = { status: 'loading' } | { status: 'ready'; trips: TripListItem[] } | { status: 'error' };
export function useMyPageController() {
  const [state, setState] = useState<MyPageState>({ status: 'loading' });
  const [tripState, setTripState] = useState<TripListState>({ status: 'loading' });
  const [legalLinkState, setLegalLinkState] = useState(initialLegalLinkOpenState);
  const legalRef = useRef(initialLegalLinkOpenState),
    generation = useRef(0),
    owner = useRef<string | null>(null);
  const setLegal = useCallback((s: LegalLinkOpenState) => {
    legalRef.current = s;
    setLegalLinkState(s);
  }, []);
  const login = useCallback((message?: string) => {
    owner.current = null;
    setTripState({ status: 'loading' });
    setState({ status: 'needsLogin', message });
  }, []);
  const authFailure = useCallback(
    async (e: unknown, id: number) => {
      if (!isMobileAuthSessionError(e)) return false;
      await clearStoredSession();
      if (generation.current === id) login('다시 로그인해주세요.');
      return true;
    },
    [login],
  );
  const loadTrips = useCallback(async () => {
    const id = generation.current;
    setTripState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    try {
      const { trips } = await listMyTrips();
      if (generation.current === id) setTripState({ status: 'ready', trips });
    } catch (e) {
      if (generation.current !== id || (await authFailure(e, id))) return;
      setTripState((s) => (s.status === 'ready' ? s : { status: 'error' }));
    }
  }, [authFailure]);
  const load = useCallback(async () => {
    const id = ++generation.current;
    setState((s) => (s.status === 'ready' ? s : { status: 'loading' }));
    try {
      const stored = await readStoredSession();
      if (generation.current !== id) return;
      if (stored.status !== 'ready') {
        login(stored.status === 'corrupt' ? '다시 로그인해주세요.' : undefined);
        return;
      }
      const me = await getMeWithRefresh();
      if (generation.current !== id) return;
      if (owner.current !== me.user.id) setTripState({ status: 'loading' });
      owner.current = me.user.id;
      setState({ status: 'ready', me });
      void loadTrips();
    } catch (e) {
      if (generation.current !== id || (await authFailure(e, id))) return;
      // Refocusing invalidates the previous trip request. If the profile refresh fails,
      // keep any confirmed trips but offer a retry instead of an orphaned skeleton.
      setTripState((s) => (s.status === 'loading' ? { status: 'error' } : s));
      setState((s) => (s.status === 'ready' ? s : { status: 'error' }));
    }
  }, [authFailure, loadTrips, login]);
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        generation.current++;
      };
    }, [load]),
  );
  const openLegalLinkRow = (id: LegalLinkId) => {
    void openLegalLink({
      id,
      getState: () => legalRef.current,
      setState: setLegal,
      opener: (url) => Linking.openURL(url),
    });
  };
  return { state, tripState, legalLinkState, load, loadTrips, openLegalLinkRow };
}
