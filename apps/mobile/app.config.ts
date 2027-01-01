import type { ConfigContext, ExpoConfig } from 'expo/config';

import appJson from './app.json' with { type: 'json' };

const kakaoNativeAppKey = process.env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY?.trim();
const googleMapsAndroidApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY?.trim();
// Sharing is opt-in: API enablement alone does not make Android application restrictions valid on iOS.
const googleMapsIosApiKey =
  process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY?.trim() ||
  (process.env.GOOGLE_MAPS_IOS_USE_ANDROID_KEY === 'true' ? googleMapsAndroidApiKey : undefined);
const inviteLinkHost = process.env.EXPO_PUBLIC_INVITE_LINK_HOST?.trim();
const usesRealProviderAuth = process.env.EXPO_PUBLIC_AUTH_DEV_MODE !== 'true';
const isPreviewBuild = process.env.EAS_BUILD_PROFILE === 'preview';

if (isPreviewBuild && usesRealProviderAuth && !kakaoNativeAppKey) {
  throw new Error('EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY is required for EAS preview Kakao native login builds.');
}

if (process.env.EAS_BUILD_PLATFORM === 'ios' && !googleMapsIosApiKey) {
  throw new Error('EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY is required for iOS Google Maps native builds.');
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const baseConfig = appJson.expo as ExpoConfig;
  const iosConfig = baseConfig.ios ?? {};
  const androidConfig = baseConfig.android ?? {};
  const androidMapsConfig = googleMapsAndroidApiKey
    ? {
        config: {
          ...androidConfig.config,
          googleMaps: {
            ...androidConfig.config?.googleMaps,
            apiKey: googleMapsAndroidApiKey,
          },
        },
      }
    : {};
  const kakaoPlugin: NonNullable<ExpoConfig['plugins']> = kakaoNativeAppKey
    ? [['@react-native-seoul/kakao-login', { kakaoAppKey: kakaoNativeAppKey, overrideKakaoSDKVersion: '2.22.0' }]]
    : [];
  const plugins: NonNullable<ExpoConfig['plugins']> = [
    'expo-router',
    [
      'expo-share-intent',
      {
        iosActivationRules: {
          NSExtensionActivationSupportsText: true,
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
        },
        androidIntentFilters: ['text/plain'],
      },
    ],
    'expo-secure-store',
    ['expo-splash-screen', { image: './assets/brand/splash.png', backgroundColor: '#FFF8EE', imageWidth: 148 }],
    ['expo-build-properties', { ios: { deploymentTarget: '15.5' } }],
    'expo-notifications',
    ['expo-build-properties', { ios: { deploymentTarget: '15.5' } }],
    [
      'expo-location',
      {
        locationWhenInUsePermission: '현재 위치를 기준으로 다음 장소까지의 경로 미리보기를 보여드려요.',
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission: '영수증을 촬영하려면 카메라 접근이 필요해요.',
      },
    ],
    ...kakaoPlugin,
    [
      'expo-font',
      {
        fonts: [
          './assets/fonts/Pretendard-Regular.otf',
          './assets/fonts/Pretendard-SemiBold.otf',
          './assets/fonts/Pretendard-Bold.otf',
          './assets/fonts/Jua-Regular.ttf',
        ],
      },
    ],
  ];

  return {
    ...config,
    ...baseConfig,
    extra: { ...config.extra, ...baseConfig.extra, androidMapsConfigured: Boolean(googleMapsAndroidApiKey) },
    plugins,
    ios: {
      ...iosConfig,
      config: {
        ...iosConfig.config,
        ...(googleMapsIosApiKey ? { googleMapsApiKey: googleMapsIosApiKey } : {}),
      },
      associatedDomains: inviteLinkHost
        ? unique([...(iosConfig.associatedDomains ?? []), `applinks:${inviteLinkHost}`])
        : iosConfig.associatedDomains,
      infoPlist: {
        ...iosConfig.infoPlist,
        ...(kakaoNativeAppKey ? { KAKAO_APP_SCHEME: `kakao${kakaoNativeAppKey}` } : {}),
      },
    },
    android: {
      ...androidConfig,
      ...androidMapsConfig,
      intentFilters: [
        ...(androidConfig.intentFilters ?? []),
        ...(inviteLinkHost
          ? [
              {
                action: 'VIEW',
                autoVerify: true,
                data: [{ scheme: 'https', host: inviteLinkHost, pathPrefix: '/invite' }],
                category: ['BROWSABLE', 'DEFAULT'],
              },
            ]
          : []),
      ],
    },
  };
};

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}
