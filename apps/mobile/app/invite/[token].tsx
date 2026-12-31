import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { readStoredSession } from '../../lib/auth/session';
import { ScreenBackground, theme } from '../../lib/design';
import { V3Button } from '../../lib/trip-ui/SecondaryScreenRows';
import { acceptTripInvite } from '../../lib/trips/trip-api';
import {
  buildInviteInvalidViewModel,
  buildInviteLoginRequiredViewModel,
  getInviteAcceptErrorViewModel,
  inviteRouteToken,
  toInviteAcceptViewModel,
  type InviteAcceptAction,
  type InviteAcceptViewModel,
} from '../../lib/trips/invite';
import { setPendingInviteLoginHandoffForToken } from '../../lib/trips/invite-login-handoff';
import { tripTodayPath } from '../../lib/trips/routes';

type InviteAcceptScreenState = { status: 'loading' } | { status: 'ready'; viewModel: InviteAcceptViewModel };

export default function InviteAcceptScreen() {
  const params = useLocalSearchParams();
  const token = inviteRouteToken(params);
  return <InviteAcceptance key={token ?? 'invalid'} token={token} />;
}

function InviteAcceptance({ token }: { token: string | null }) {
  const generation = useRef(0);
  const [state, setState] = useState<InviteAcceptScreenState>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });

    const request = ++generation.current;
    if (!token) {
      setState({ status: 'ready', viewModel: buildInviteInvalidViewModel() });
      return;
    }

    try {
      const stored = await readStoredSession();
      if (request !== generation.current) return;
      if (stored.status !== 'ready') {
        setState({ status: 'ready', viewModel: buildInviteLoginRequiredViewModel() });
        return;
      }
      const response = await acceptTripInvite(token);
      if (request === generation.current) {
        setState({ status: 'ready', viewModel: toInviteAcceptViewModel(response) });
      }
    } catch (error) {
      if (request !== generation.current) return;
      setState({ status: 'ready', viewModel: getInviteAcceptErrorViewModel(error) });
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        generation.current += 1;
      };
    }, [load]),
  );

  const runAction = useCallback(
    (action: InviteAcceptAction, viewModel: InviteAcceptViewModel) => {
      if (action === 'retry') {
        void load();
        return;
      }
      if (action === 'login') {
        const handoff = setPendingInviteLoginHandoffForToken(token);
        if (!handoff) {
          setState({ status: 'ready', viewModel: buildInviteInvalidViewModel() });
          return;
        }
        router.replace('/login');
        return;
      }
      if (action === 'viewMeeting' && viewModel.meetingId) {
        router.replace(`/meetings/${viewModel.meetingId}`);
        return;
      }
      if (action === 'viewTrip' && viewModel.tripId) {
        router.replace(tripTodayPath(viewModel.tripId));
        return;
      }
      router.replace('/');
    },
    [load, token],
  );

  return (
    <ScreenBackground>
      <ScrollView contentContainerStyle={styles.scrollContent} style={styles.scroll}>
        <View style={styles.content}>
          {state.status === 'loading' ? (
            <View style={styles.centeredContent}>
              <ActivityIndicator color={theme.color.v3.button.primary} />
              <Text style={styles.message}>초대 링크를 확인하고 있어요.</Text>
            </View>
          ) : (
            <InviteAcceptResult onAction={runAction} viewModel={state.viewModel} />
          )}
        </View>
      </ScrollView>
    </ScreenBackground>
  );
}

function InviteAcceptResult({
  onAction,
  viewModel,
}: {
  onAction: (action: InviteAcceptAction, viewModel: InviteAcceptViewModel) => void;
  viewModel: InviteAcceptViewModel;
}) {
  return (
    <>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.title}>
        {viewModel.title}
      </Text>
      <Text style={styles.message}>{viewModel.message}</Text>
      <View style={styles.actionGroup}>
        <V3Button
          label={viewModel.primaryLabel}
          onPress={() => onAction(viewModel.primaryAction, viewModel)}
        />
        {viewModel.secondaryAction && viewModel.secondaryLabel ? (
          <V3Button
            tone="plain"
            label={viewModel.secondaryLabel}
            onPress={() => onAction(viewModel.secondaryAction!, viewModel)}
          />
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: theme.space[4] },
  scroll: {
    backgroundColor: theme.color.v3.canvas,
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: theme.space[7],
  },
  centeredContent: {
    alignItems: 'center',
    gap: theme.space[4],
  },
  title: {
    color: theme.color.textStrong,
    fontFamily: theme.font.family.display,
    fontSize: theme.font.size.titleLg,
    textAlign: 'center',
  },
  message: {
    color: theme.color.textBody,
    fontFamily: theme.font.family.regular,
    textAlign: 'center',
  },
  actionGroup: {
    gap: theme.space[3],
  },
});
