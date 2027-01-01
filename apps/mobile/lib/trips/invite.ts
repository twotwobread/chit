import type {
  AcceptTripInviteResponse,
  CreateMeetingInviteResponse,
  CreateTripInviteResponse,
  GetTripDetailResponse,
} from '@i-um/api-contract';
import type { ShareContent } from 'react-native';
import type { ExecutionParamType, LinkType, TextTemplateType } from 'react-native-kakao-share-link';

const inviteTokenPattern = /^[A-Za-z0-9_-]{32,128}$/;
const kakaoInviteTokenParamKey = 'inviteToken';

export type InviteShareInput = {
  tripName?: string;
  title?: string;
  inviteUrl: string;
  scope?: 'meeting' | 'trip';
};

export type InviteViewModel = {
  token: string;
  inviteUrl: string;
  expiresAt: string;
  expiryLabel: string;
  statusLabel: string;
};

export type InviteAcceptAction = 'viewMeeting' | 'viewTrip' | 'login' | 'home' | 'retry';

export type InviteAcceptViewModel = {
  kind:
    | 'accepted'
    | 'acceptedMeeting'
    | 'alreadyMember'
    | 'alreadyMeetingMember'
    | 'ownerAlready'
    | 'meetingOwnerAlready'
    | 'loginRequired'
    | 'authRequired'
    | 'forbidden'
    | 'expired'
    | 'invalid'
    | 'retryableError';
  title: string;
  message: string;
  primaryAction: InviteAcceptAction;
  primaryLabel: string;
  secondaryAction?: InviteAcceptAction;
  secondaryLabel?: string;
  tripId?: string;
  tripName?: string;
  meetingId?: string;
  meetingName?: string;
};

export function canCreateTripInvite(
  tripDetail: GetTripDetailResponse | null,
  currentUserId: string | null | undefined,
): boolean {
  return Boolean(tripDetail && currentUserId && tripDetail.trip.createdBy === currentUserId);
}

export function toInviteViewModel(response: CreateMeetingInviteResponse | CreateTripInviteResponse): InviteViewModel {
  if (inviteTokenFromInviteUrl(response.invite.inviteUrl) !== response.invite.token) {
    throw new Error('초대 링크를 확인할 수 없어요.');
  }
  return {
    token: response.invite.token,
    inviteUrl: response.invite.inviteUrl,
    expiresAt: response.invite.expiresAt,
    expiryLabel: `만료: ${formatInviteExpiry(response.invite.expiresAt)}`,
    statusLabel: response.created ? '초대 링크가 준비됐어요.' : '기존 초대 링크를 불러왔어요.',
  };
}

export function buildInviteCopyText(inviteUrl: string): string {
  return inviteUrl;
}

export function isInviteTokenFormatValid(token: string | null | undefined): token is string {
  return typeof token === 'string' && token === token.trim() && inviteTokenPattern.test(token);
}

export function toInviteAcceptViewModel(response: AcceptTripInviteResponse): InviteAcceptViewModel {
  if (response.scope === 'meeting') {
    const meetingName = response.meetingName ?? '초대받은 모임';
    if (response.role === 'owner' && response.alreadyAccepted) {
      return {
        kind: 'meetingOwnerAlready',
        title: '이미 모임장으로 참여 중인 모임이에요.',
        message: `${meetingName} 모임으로 이동할 수 있어요.`,
        primaryAction: 'viewMeeting',
        primaryLabel: '모임 보기',
        meetingId: response.meetingId,
        meetingName: response.meetingName,
      };
    }
    if (response.alreadyAccepted) {
      return {
        kind: 'alreadyMeetingMember',
        title: '이미 참여 중인 모임이에요.',
        message: `${meetingName} 모임으로 이동할 수 있어요.`,
        primaryAction: 'viewMeeting',
        primaryLabel: '모임 보기',
        meetingId: response.meetingId,
        meetingName: response.meetingName,
      };
    }
    return {
      kind: 'acceptedMeeting',
      title: '모임에 참여했어요.',
      message: `${meetingName} 모임의 일정과 멤버를 함께 볼 수 있어요.`,
      primaryAction: 'viewMeeting',
      primaryLabel: '모임 보기',
      meetingId: response.meetingId,
      meetingName: response.meetingName,
    };
  }

  const tripName = response.tripName ?? '초대받은 여행';
  if (response.role === 'owner' && response.alreadyAccepted) {
    return {
      kind: 'ownerAlready',
      title: '이미 주최자로 참여 중인 일정이에요.',
      message: `${tripName} 일정으로 이동할 수 있어요.`,
      primaryAction: 'viewTrip',
      primaryLabel: '일정 보기',
      tripId: response.tripId,
      tripName: response.tripName,
    };
  }

  if (response.alreadyAccepted) {
    return {
      kind: 'alreadyMember',
      title: '이미 참여 중인 일정이에요.',
      message: `${tripName} 일정으로 이동할 수 있어요.`,
      primaryAction: 'viewTrip',
      primaryLabel: '일정 보기',
      tripId: response.tripId,
      tripName: response.tripName,
    };
  }

  return {
    kind: 'accepted',
    title: '일정에 참여했어요.',
    message: `${tripName} 일정을 함께 볼 수 있어요.`,
    primaryAction: 'viewTrip',
    primaryLabel: '일정 보기',
    tripId: response.tripId,
    tripName: response.tripName,
  };
}

export function buildInviteLoginRequiredViewModel(): InviteAcceptViewModel {
  return {
    kind: 'loginRequired',
    title: '로그인이 필요합니다.',
    message: '로그인하면 자동으로 참여를 시도해요. 이어지지 않으면 초대 링크를 다시 열어주세요.',
    primaryAction: 'login',
    primaryLabel: '로그인하기',
    secondaryAction: 'home',
    secondaryLabel: '홈으로',
  };
}

export function buildInviteAuthRequiredViewModel(): InviteAcceptViewModel {
  return {
    kind: 'authRequired',
    title: '다시 로그인해주세요.',
    message: '로그인하면 자동으로 참여를 시도해요. 이어지지 않으면 초대 링크를 다시 열어주세요.',
    primaryAction: 'login',
    primaryLabel: '로그인하기',
    secondaryAction: 'home',
    secondaryLabel: '홈으로',
  };
}

export function buildInviteInvalidViewModel(): InviteAcceptViewModel {
  return {
    kind: 'invalid',
    title: '초대 링크를 확인할 수 없어요.',
    message: '받은 초대 링크를 다시 열어주세요. 계속 열리지 않으면 주최자에게 새 링크를 요청해주세요.',
    primaryAction: 'home',
    primaryLabel: '홈으로',
  };
}

export function getInviteAcceptErrorViewModel(error: unknown): InviteAcceptViewModel {
  const status = getErrorStatus(error);
  const code = getErrorCode(error);

  if (status === 401 || code === 'UNAUTHORIZED' || code === 'INVALID_REFRESH_TOKEN') {
    return buildInviteAuthRequiredViewModel();
  }
  if (status === 403 || code === 'FORBIDDEN') {
    return {
      kind: 'forbidden',
      title: '이 초대로 참여할 권한이 없어요.',
      message: '주최자에게 참여 권한을 확인하고 새 링크를 요청해주세요.',
      primaryAction: 'home',
      primaryLabel: '홈으로',
    };
  }
  if (status === 410 || code === 'INVITE_EXPIRED') {
    return {
      kind: 'expired',
      title: '초대 링크가 만료됐어요.',
      message: '주최자에게 새 링크를 요청해주세요.',
      primaryAction: 'home',
      primaryLabel: '홈으로',
    };
  }
  if (status === 400 || status === 404 || code === 'VALIDATION_ERROR' || code === 'INVITE_NOT_FOUND') {
    return buildInviteInvalidViewModel();
  }

  return {
    kind: 'retryableError',
    title: '초대 링크를 확인할 수 없어요.',
    message: '잠시 후 다시 시도해주세요.',
    primaryAction: 'retry',
    primaryLabel: '다시 시도',
    secondaryAction: 'home',
    secondaryLabel: '홈으로',
  };
}

export function buildKakaoInviteTemplate(input: InviteShareInput): TextTemplateType {
  const noun = inviteScopeNoun(input);
  const text = `${noun} 초대가 왔어요.\n칫에서 함께 일정을 확인해요.\n${input.inviteUrl}`;
  const link = buildKakaoInviteLink(input.inviteUrl);

  return {
    text,
    link,
    buttons: [
      {
        title: '칫에서 참여하기',
        link,
      },
    ],
  };
}

export function toKakaoInviteRedirectPath(
  params: Record<string, string | string[] | undefined>,
): `/invite/${string}` | null {
  const token = params[kakaoInviteTokenParamKey];
  return typeof token === 'string' && isInviteTokenFormatValid(token) ? `/invite/${token}` : null;
}

export function buildFallbackShareContent(input: InviteShareInput): ShareContent {
  const noun = inviteScopeNoun(input);
  return {
    title: `칫 ${noun} 초대`,
    message: `${noun} 초대가 왔어요.\n칫에서 함께 일정을 확인해요.\n${input.inviteUrl}`,
    url: input.inviteUrl,
  };
}

export function getInviteActionErrorMessage(error: unknown): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === 'FORBIDDEN') {
    return '일정 주최자만 초대 링크를 만들 수 있어요.';
  }
  if (code === 'NOT_FOUND') {
    return '일정을 찾을 수 없어요.';
  }
  return '초대 링크를 만들 수 없어요. 잠시 후 다시 시도해주세요.';
}

export function getKakaoShareFailureMessage(): string {
  return '카카오톡 공유를 열 수 없어요. 링크를 복사하거나 다른 앱으로 공유해보세요.';
}

function inviteScopeNoun(input: InviteShareInput): string {
  return input.scope === 'meeting' ? '모임' : '일정';
}

function buildKakaoInviteLink(inviteUrl: string): LinkType {
  const executionParams = buildKakaoInviteExecutionParams(inviteUrl);
  if (!executionParams) {
    return { webUrl: inviteUrl, mobileWebUrl: inviteUrl };
  }
  return {
    webUrl: inviteUrl,
    mobileWebUrl: inviteUrl,
    iosExecutionParams: executionParams,
    androidExecutionParams: executionParams,
  };
}

function buildKakaoInviteExecutionParams(inviteUrl: string): ExecutionParamType[] | null {
  const token = inviteTokenFromInviteUrl(inviteUrl);
  return token ? [{ key: kakaoInviteTokenParamKey, value: token }] : null;
}

function inviteTokenFromInviteUrl(inviteUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(inviteUrl);
  } catch {
    return null;
  }

  const token = parsed.pathname.slice('/invite/'.length);
  if (!['http:', 'https:'].includes(parsed.protocol) || !isInviteTokenFormatValid(token)) {
    return null;
  }
  return inviteUrl === `${parsed.origin}/invite/${token}` ? token : null;
}

export function inviteRouteToken(params: Record<string, string | string[] | undefined>): string | null {
  const token = params.token;
  return Object.keys(params).length === 1 && typeof token === 'string' && isInviteTokenFormatValid(token)
    ? token
    : null;
}

function getErrorStatus(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = Number(error.status);
    return Number.isFinite(status) ? status : null;
  }
  return null;
}

function getErrorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null) {
    return '';
  }
  if ('code' in error && typeof error.code === 'string') {
    return error.code;
  }
  if (!('body' in error) || typeof error.body !== 'object' || error.body === null) {
    return '';
  }
  const body = error.body as { error?: { code?: unknown } };
  return typeof body.error?.code === 'string' ? body.error.code : '';
}

function formatInviteExpiry(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
