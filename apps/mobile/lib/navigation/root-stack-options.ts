import { theme } from '../design/theme';

export function buildRootStackScreenOptions(platform: string, expoGo: boolean) {
  // Expo Go on iOS controls the status bar globally and rejects per-screen styles.
  const globalStatusBar = platform === 'ios' && expoGo;
  return {
    contentStyle: { backgroundColor: theme.color.bg },
    headerShown: false,
    ...(globalStatusBar ? {} : { statusBarStyle: 'dark' as const }),
  };
}
