# Feature Slice: Chit Ledger × Memory 브랜드/디자인 시스템

## Metadata

- GitHub Issue: not yet assigned
- Status: Approved for design source of truth
- Created: 2026-07-19
- Updated: 2027-01-01
- Source: user-approved Chit redesign discussion and Ledger × Memory mockup review
- Scope type: Brand/design documentation first; implementation follows in separate slices

## Goal

[Chit의 제품 정체성](../product/identity.md)을 화면에 표현하는 기준이다. 이동 중에는 다음 행동이 먼저 보이고, 정산할 때는 금액과 근거가 읽혀야 한다.

브랜드 중심 문장:

```text
기록은 정확하게, 기억은 다정하게.
```

## Brand Decision

- 공식 브랜드명: `chit.` 또는 문맥상 `칫 Chit`.
- 앱 내 짧은 표기: `chit.` wordmark 또는 `칫`.
- 앱 아이콘과 시작 화면에는 두 줄 심볼을, 홈·로그인·마이페이지에는 가로형 워드마크를 쓴다.
- Receipt, ticket, stamp 모티프는 completion/share/report/invite/memory 같은 시그니처 순간에만 제한적으로 사용한다.

## Visual priorities

- 오늘 화면에서 다음 목적지와 길찾기 동작을 쉽게 찾을 수 있게 한다.
- 장부와 정산에서는 통화, 금액, 결제자와 부담자 차이를 선명하게 보여준다.
- 따뜻한 표현은 여행의 완료, 공유, 회고에 집중한다.
- Design ratio: 정확함 50% + 따뜻함 35% + 위트 15%.

## Design Concept: Ledger × Memory

한 화면에서 금융과 추억을 어설프게 섞지 않는다. 같은 브랜드 안에 두 가지 모드를 둔다.

| Area | Impression | Design mode |
|---|---|---|
| 지출·정산 | 정확함, 신뢰, 명확함 | Paper White, 정렬된 숫자, 명확한 상태색 |
| 여행·모임 기록 | 따뜻함, 관계, 추억 | Receipt Cream, 사진, 티켓/스티커 요소 |
| 모임 | 지속성, 소속감 | 그룹별 컬러, clean icon, 멤버 아바타 |

돈을 다룰 때는 장부처럼 명확하고, 지난 기록을 볼 때는 사진첩처럼 따뜻해야 한다.

## Color System

| Role | Name | Hex | Usage |
|---|---|---:|---|
| Brand | Chit Coral | `#FF6258` | 로고 dot, 선택 상태, 브랜드 포인트 |
| Action | Action Coral | `#C9433B` | 주요 버튼, 접근성이 필요한 핵심 액션 |
| Memory bg | Receipt Cream | `#FFF8EE` | 홈, 모임, 여행/약속 기록, 기억 화면 |
| Ledger bg | Paper White | `#FFFFFF` | 지출 입력, 정산 상세, 계산 영역 |
| Text/core | Ledger Ink | `#22242A` | 제목, 금액, 핵심 정보, dark summary |
| Neutral | Soft Gray | `#F2F3F5` | 구분선, 비활성 영역, subtle controls |
| Success | Clear Green | `#168A5B` | 정산 완료, 송금 완료, 받을 돈 positive state |
| Danger | Alert Red | `#D83A45` | 미납, 오류, 삭제, 위험 액션 |
| Info | Info Blue | `#3478D4` | 안내, 외부 링크, 환율/정보 |
| Accent | Ticket Yellow | `#FFC845` | 티켓/기록 보조 포인트, warm accent |

### 3차 모바일 시안

360dp 기준으로 콘텐츠 좌우에 18dp를 둔다. 공통 배경은 베이지 `#FFF8EE`다. 흰 카드는 모서리를 22dp로 둥글게 하고 그림자와 테두리를 생략한다. 일반 목록은 높이 64dp의 행에 42dp 정사각형 아이콘을 놓고 모서리 반경을 16dp로 둔다. 행 사이에는 여백을 둔다.

- 제목과 핵심 정보는 `#24262E`, 설명은 `#626671`을 사용한다. 기본 동작 버튼은 높이 50dp, 반경 15dp, 배경 `#C63F34`다.
- 일정 날짜는 선택한 항목만 `#272932`로 채운다. 장소 아이콘은 점선으로 연결하고 숙소와 이동 방식을 한 카드에 모은다.
- 장부의 지출 비중과 지출 내역 제목은 카드 밖에 둔다. 돋보기를 누르면 검색창이 같은 줄에서 펼쳐진다.
- 정산 화면은 결과로 시작한다. 여행 지갑은 자금 출처를 두 행으로 표시하고 닫기 버튼을 아래에 둔다.

### Color Rules

- 코랄로 금융 상태를 표현하지 않는다. Chit Coral은 brand/action/selection 담당이다.
- 완료는 Clear Green, 오류·미납·삭제는 Alert Red, 정보와 외부 링크는 Info Blue를 사용한다.
- 지출/정산 화면의 기본 surface는 Paper White다.
- 모임/기록/홈의 기본 atmosphere는 Receipt Cream이다.
- Ledger Ink는 금액과 제목의 신뢰감을 담당한다.
- Ticket Yellow와 receipt/ticket motif는 장식 포인트이며 반복 UI의 주색이 아니다.
- Raw hex는 `apps/mobile/lib/design/theme.ts` 같은 token source에만 둔다.
- 작은 텍스트는 역할별 대비를 보장한다. 보조 문구와 비선택 탭은 `textMuted`, 작은 받을/보낼 금액은 더 진한 `credit`/`debit`, Ledger Ink 배경의 강조 문구는 `textAccentOnDark`를 사용한다. 브랜드/상태 fill 색상과 텍스트 색상을 반드시 같게 만들지 않는다.
- 일반 텍스트는 실제 배경에서 4.5:1 이상으로 검사한다. 보조 문구라는 이유로 3:1 기준을 적용하지 않는다. 대비 검사의 실제 조합은 `apps/mobile/lib/design/contrast-audit.ts`에서 관리한다.

## Logo and Motifs

### Logo

**두 점을 잇는 길**은 여행 중 다음 장소로 이어지는 흐름을 담는다. 첫 점은 `i`의 점, 두 번째 점은 `chit.`의 마침표다. 두 점 모두 Chit Coral을 사용한다. `t`의 가로획이 첫 점에서 오른쪽으로 올라가고 세로획의 아랫부분이 마지막 점으로 휜다.

| 위치 | 표현 | 기준 파일 |
|---|---|---|
| 앱 아이콘 | Ledger Ink 바탕 위에 Receipt Cream으로 `ch`와 `it.`을 두 줄로 쓴다. 두 줄의 좌우 끝을 맞추고 모서리 마스크는 OS에 맡긴다. | `assets/brand/chit-app-icon.svg` |
| 시작 화면 | Receipt Cream 배경에 잉크색 두 줄 심볼을 중앙에 놓는다. 별도의 문구나 대기 시간을 추가하지 않는다. | `assets/brand/logo-mark.svg`, `assets/brand/splash.png` |
| 홈·로그인·마이페이지 | 밝은 화면에서 가로형 `BrandStamp`를 쓴다. 너비는 작은 상태 안내 54, 홈·마이페이지 70, 로그인 92다. | `lib/design/components/brand.tsx`, `assets/brand/logo-wordmark.svg` |
| 어두운 배경 | 크림색 글자와 코랄색 두 점을 유지한다. | `assets/brand/logo-wordmark-dark.svg` |

**로고 사용 기준**

- Chit을 식별할 필요가 있는 곳에만 완성된 두 줄 심볼 또는 가로형 워드마크를 사용한다. 로고의 두 점이나 곡선을 떼어 장식으로 반복하지 않는다.
- 오늘 일정 완료와 장부 마감은 상태 문구와 다음 행동에 집중한다. 별도의 로고나 장식을 넣지 않는다.
- 장부 마감은 송금 완료를 뜻하지 않는다. 금액과 송금 여부는 기존 문구와 의미별 색상으로 안내한다.

원본과 내보내기 파일은 모두 `apps/mobile/` 기준이다. iOS용 `assets/icon.png`는 원본과 동일한 1024px 불투명 정사각형이다. Android용 `assets/adaptive-icon.png`는 같은 심볼의 배경을 제거하고 SVG 뷰박스를 `-122 -122 756 756`으로 넓혀 투명 여백을 둔다. 배경은 `app.json`의 Ledger Ink가 담당한다. 시작 화면은 `app.config.ts`에서 설정한다. 런처와 시작 화면 변경은 새 네이티브 빌드로 확인한다.

### 공유와 기록

공유용 정산 이미지, 리포트, 초대장에 출처 표기가 필요하면 한 곳에만 로고를 배치한다. 반복되는 목록, 버튼, 탭, 입력 폼에는 브랜드 장식을 추가하지 않는다.

## Typography

- 기본 서체는 Pretendard 계열을 유지한다.
- 일반 텍스트는 부드럽고 편안하게 읽힌다.
- 금액은 굵고 크게, tabular numbers를 사용한다.
- 승인된 3차 모바일 시안에서는 배민 주아를 화면 제목과 여행 카드의 짧은 제목에 사용한다. 홈과 하단 탭의 기존 서체는 유지한다.
- 날짜, 시간, 금액, 명단, 설명, 입력값, 버튼은 Pretendard로 표시한다. 특히 정산의 결제액과 부담액은 같은 기준선에 맞춰 비교할 수 있게 한다.

정산 화면의 핵심 정보는 한 문장과 하나의 숫자로 이해되어야 한다.

```text
이번 여행에서 수영님이 받을 금액
+128,400원
```

## Information Architecture Direction

Root는 현재 앱의 2-depth 구조를 유지한다.

```text
Root: 홈 / 마이
↓
모임 상세: 일반 상세 페이지, 하단 nav 전환 없음
↓
Event Shell: 여행/데이트/약속에 진입했을 때만 작업 탭 전환
```

모임 상세는 다음을 보여준다.

- 다음 여행이나 모임.
- 현재 진행 중인 정산.
- 최근 기록.
- 함께한 횟수, 방문한 도시, 총 여행일 같은 group stats.
- 멤버와 초대/설정.

Event Shell은 event type에 따라 탭을 조정한다.

- 여행: 오늘 / 일정 / 지도 / 장부 / 정산.
- 데이트·약속: 일정 또는 오늘 / 장소 / 장부 / 정산 등 더 가벼운 구조.

## Settlement UX Principles

정산에서는 귀여움보다 설명 가능성이 우선이다.

각 지출 카드에는 다음이 드러나야 한다.

- 누가 결제했는지.
- 총금액.
- 누가 참여했는지.
- 어떻게 나눴는지.
- 수정된 적이 있는지.

최종 정산은 결과만 보여주지 않고 계산 근거를 확인할 수 있어야 한다.

```text
민수가 수영에게 42,000원을 보내요
식사 31,000원 + 택시 11,000원
```

지출을 펼치면 결제자와 각 참여자의 실제 부담액을 영수증처럼 한 줄씩 정렬한다. 합계와 정산 제외 여부를 구분하고 통화가 다른 금액은 따로 표시한다. 최종 내역을 검토하는 단계에서 정산 요청을 보내거나 장부를 자동으로 닫지 않는다.

정산 상태는 명확하게 분리한다.

- 입력 중.
- 정산 준비 완료.
- 정산 요청됨.
- 일부 송금 완료.
- 모두 정산 완료.

지출 수정 이력은 공동 비용 신뢰에 영향을 주므로 후속 기능에서 audit/log UX를 고려한다.

## Component Language

- `ScreenBackground`: Receipt Cream 기본.
- `Card`: Paper White ledger surface 기본.
- `MemoryCard`: Receipt Cream 또는 photo/ticket accent surface.
- `LedgerSummaryCard`: Paper White 또는 Ledger Ink surface with tabular money.
- `PrimaryButton`: Action Coral + Paper White text.
- `SecondaryButton`: Paper White/Soft Gray + Ledger Ink.
- `Badge/Pill`: state-specific semantic color.
- `TabButton`: selected Coral signal, not large decorative fill.
- `AmountText`: tabular, high contrast, green/red for credit/debit when semantic.
- Product iconography: vector/custom rounded icon set. Product UI에서 emoji를 structural icon으로 쓰지 않는다.

## Copy Voice

- Korean first.
- 짧고 다정하지만 계산은 단호하게.
- 실패/오류에서는 장난치지 않고 복구 방법을 먼저 말한다.

Examples:

```text
기록은 정확하게, 기억은 다정하게.
정산할 돈만 딱 확인해요.
이 기록은 모임에 남아요.
계산 근거를 볼 수 있어요.
정산을 불러올 수 없어요. 잠시 후 다시 시도해주세요.
```

## Accessibility and Quality

- Money surfaces require high contrast.
- Color is not the only state indicator.
- Touch targets stay at least 44pt.
- Reduced motion should be respected.
- Motion should explain completion or state transition, not decorate randomly.
- iOS and Android should remain visually and interactively equivalent.

## Implementation Source Mapping

| Area | Source / target |
|---|---|
| Brand/design spec | `docs/features/0341-chit-brand-design-system.md` |
| Mobile tokens | `apps/mobile/lib/design/theme.ts` |
| Shared components | `apps/mobile/lib/design/components.tsx`, `apps/mobile/lib/design/primitives.tsx` |
| Mobile UI rule | `.harness/rules/code/mobile-ui.md` |
| Brand assets | `apps/mobile/assets/brand/` |
| Expo app metadata | `apps/mobile/app.json`, `apps/mobile/app.config.ts` |

## Out of Scope for This Foundation Slice

- API/DB changes.
- Meeting/event data model migration.
- Full screen-by-screen redesign completion.

## Follow-up Implementation Order

1. Replace design-system foundation.
2. Apply to current screens.
3. Move features to meeting/event IA while refining UI.
4. Polish expense/settlement, meeting UI, interaction reactions, motion, and component details.
