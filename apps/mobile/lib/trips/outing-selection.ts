import type { MeetingMember } from '@i-um/api-contract';

import {
  buildDefaultEventParticipantMemberIds,
  buildEventParticipantSelectionRows,
  toggleEventParticipantMemberId,
  validateEventParticipantSelection,
  type EventParticipantSelectionRow,
} from './event-participants';

export type OutingSelectionState =
  | { status: 'loading'; meetingId: string; requestId: number }
  | { status: 'error'; meetingId: string; requestId: number; message: string }
  | {
      status: 'ready';
      meetingId: string;
      requestId: number;
      members: readonly MeetingMember[];
      currentUserId: string;
      selectedMemberIds: string[];
    };

const loadError = '참여자를 불러오지 못했어요. 다시 시도해주세요.';

export function startOutingSelection(meetingId: string, previous: OutingSelectionState | null): OutingSelectionState {
  return { status: 'loading', meetingId, requestId: (previous?.requestId ?? 0) + 1 };
}

function isCurrent(state: OutingSelectionState, requestId: number, meetingId?: string): boolean {
  return (
    state.status === 'loading' && state.requestId === requestId && (meetingId ?? state.meetingId) === state.meetingId
  );
}

export function resolveOutingSelection(
  state: OutingSelectionState,
  requestId: number,
  meetingId: string,
  members: readonly MeetingMember[],
  currentUserId: string | null | undefined,
): OutingSelectionState {
  if (!isCurrent(state, requestId, meetingId)) return state;
  const fail = (message: string): OutingSelectionState => ({ status: 'error', meetingId, requestId, message });
  if (members.length === 0) return fail('모임 멤버가 없어 약속을 만들 수 없어요. 다시 시도해주세요.');
  if (!currentUserId) return fail('로그인 정보를 확인하지 못했어요. 다시 시도해주세요.');
  if (!members.some((member) => member.userId === currentUserId)) {
    return fail('이 모임의 멤버로 확인되지 않았어요. 다시 시도해주세요.');
  }
  return {
    status: 'ready',
    meetingId,
    requestId,
    members,
    currentUserId,
    selectedMemberIds: buildDefaultEventParticipantMemberIds(members),
  };
}

export function failOutingSelection(state: OutingSelectionState, requestId: number): OutingSelectionState {
  if (!isCurrent(state, requestId)) return state;
  return { status: 'error', meetingId: state.meetingId, requestId, message: loadError };
}

export function toggleOutingSelection(state: OutingSelectionState, memberId: string): OutingSelectionState {
  if (state.status !== 'ready') return state;
  const target = state.members.find((member) => member.id === memberId);
  if (!target || target.userId === state.currentUserId) return state;
  return {
    ...state,
    selectedMemberIds: toggleEventParticipantMemberId(state.selectedMemberIds, memberId, state.members),
  };
}

export function outingSelectionRows(state: OutingSelectionState): EventParticipantSelectionRow[] {
  if (state.status !== 'ready') return [];
  return buildEventParticipantSelectionRows(state.members, state.selectedMemberIds, state.currentUserId);
}

export function outingSelectionError(state: OutingSelectionState): string | null {
  if (state.status === 'error') return state.message;
  if (state.status !== 'ready') return null;
  return validateEventParticipantSelection(state.members, state.selectedMemberIds, state.currentUserId);
}

/** Member IDs to submit, or null when the selection is not loaded or not valid. */
export function outingSelectionSubmitIds(state: OutingSelectionState): string[] | null {
  if (state.status !== 'ready' || outingSelectionError(state)) return null;
  return [...state.selectedMemberIds];
}
