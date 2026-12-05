# 앱 내 지도 provider를 Google Maps로 통일

- Status: Accepted
- 성격: 사용자 승인에 따른 기술 결정 이력. 현재 동작의 원본은 아래 코드입니다.

## Context

기본 지도에 표시되는 가게를 탭해 칫의 장소 상세/일정 추가 흐름으로 연결해야 합니다. 기존 `react-native-maps` 1.20.1은 Android에서 Google 지도를, iOS에서 기본 MapKit을 사용했습니다. 해당 버전의 `onPoiClick`은 Android 및 iOS Google Maps에서 지원됩니다. 기존 장소 상세/일정 추가 API도 Google place ID를 사용합니다.

## Decision

사용자 승인에 따라 검색 지도와 경로/일정 지도 모두 `PROVIDER_GOOGLE`을 명시합니다. 기본적으로 iOS 전용 공개 SDK 키를 우선 주입하고 서버 키로 대체하지 않습니다. 후속 사용자 요청(기존 Android 변수의 키에 iOS API 권한도 있음)에 따라 `GOOGLE_MAPS_IOS_USE_ANDROID_KEY=true`인 빌드만 iOS 전용 키 누락 시 Android 변수의 SDK 키를 재사용하도록 허용합니다. 현재 EAS preview는 이 명시적 공유 모드를 사용합니다. API 허용과 애플리케이션 제한은 별개이며, Android 앱 제한이 걸린 키는 iOS에서 동작하지 않으므로 기기 확인이 필요합니다. 외부 지도/길찾기 provider 선택은 변경하지 않습니다.

## Consequences

- 양 플랫폼에서 같은 POI 식별자로 기존 장소 상세 API를 재사용할 수 있습니다.
- iOS Maps SDK 활성화와 bundle identifier 제한 키, 새 네이티브 빌드가 필요합니다. OTA만으로 적용하지 않습니다.
- 실제 키 등록·API 활성화·배포는 이 코드 변경에 포함하지 않습니다.
- Android/iOS 네이티브 POI 이벤트 및 지도/시트 제스처는 기기 smoke가 필요합니다.

## Source of truth links

- `apps/mobile/app.config.ts`
- `apps/mobile/lib/trip-ui/GooglePlaceMapSearch.tsx`
- `apps/mobile/lib/trip-ui/RouteMap.tsx`
- `.env.example`, `.env.stage.example`

## Supersedes / Superseded by

없음.
