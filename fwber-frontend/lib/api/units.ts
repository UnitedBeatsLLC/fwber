import { api } from './client';
import type { Unit, UnitType, SeekingTarget } from '../units';

/**
 * /api/units client — Multi-party Stage 1.
 *
 * Formation state comes back only for units the caller belongs to (the
 * backend 404s everyone else). A declined invitation simply disappears
 * from these lists — there is no declined state to render, by design
 * (Pillar 5).
 */

export interface UnitInvitationInboxItem {
  id: number;
  unit: { id: number; unit_type: UnitType; display_name: string | null; status: string; consent_version: number };
  invitee: { user_id: number; name: string | null; display_name: string | null; avatar_url: string | null };
  invited_by: { user_id: number; name: string | null; display_name: string | null; avatar_url: string | null };
  is_invitee: boolean;
  created_at?: string;
  decisions: Array<{ member_user_id: number; decision: string }>;
}

export interface MyUnitsResponse {
  units: Unit[];
  invitations: UnitInvitationInboxItem[];
}

export async function getMyUnits(): Promise<MyUnitsResponse> {
  const response = await api.get<MyUnitsResponse>('/units/mine');
  return {
    units: Array.isArray(response?.units) ? response.units : [],
    invitations: Array.isArray(response?.invitations) ? response.invitations : [],
  };
}

export async function getUnit(unitId: number): Promise<Unit> {
  const response = await api.get<{ unit: Unit }>(`/units/${unitId}`);
  return response.unit;
}

export async function createUnit(payload: {
  unit_type: UnitType;
  display_name?: string;
  bio?: string;
  seeking_config?: { seeks: SeekingTarget[]; configurations: string[]; note?: string };
}): Promise<Unit> {
  const response = await api.post<{ unit: Unit }>('/units', payload);
  return response.unit;
}

export async function inviteToUnit(unitId: number, inviteeUserId: number): Promise<{ invitation_id: number; unit: Unit }> {
  return api.post<{ invitation_id: number; unit: Unit }>(`/units/${unitId}/invite`, {
    invitee_user_id: inviteeUserId,
  });
}

export async function respondToInvitation(
  invitationId: number,
  decision: 'accept' | 'decline',
): Promise<{ resolved: 'accepted' | 'declined' | 'pending'; unit?: Unit }> {
  return api.post(`/units/invitations/${invitationId}/respond`, { decision });
}

export async function attestMembershipConsent(unitId: number): Promise<Unit> {
  const response = await api.post<{ unit: Unit }>(`/units/${unitId}/consent`, { scope: 'membership' });
  return response.unit;
}

export async function attestReformationConsent(unitId: number): Promise<Unit> {
  const response = await api.post<{ unit: Unit }>(`/units/${unitId}/reform`, {});
  return response.unit;
}

export async function pauseUnit(unitId: number): Promise<Unit> {
  const response = await api.post<{ unit: Unit }>(`/units/${unitId}/pause`, {});
  return response.unit;
}

export async function unpauseUnit(unitId: number): Promise<Unit> {
  const response = await api.post<{ unit: Unit }>(`/units/${unitId}/unpause`, {});
  return response.unit;
}

export async function withdrawFromUnit(unitId: number): Promise<Unit> {
  const response = await api.post<{ unit: Unit }>(`/units/${unitId}/withdraw`, {});
  return response.unit;
}

export async function updateUnitSeeking(
  unitId: number,
  seeking_config: { seeks: SeekingTarget[]; configurations: string[]; note?: string },
): Promise<Unit> {
  const response = await api.put<{ unit: Unit }>(`/units/${unitId}/seeking`, seeking_config);
  return response.unit;
}

export interface UnitBoundariesResponse {
  unit_id: number;
  members: Array<{ user_id: number; source: 'unit' | 'global' | 'none'; boundaries: Record<string, unknown> }>;
  effective: Record<string, unknown> & { hard_limits: string[] };
}

export async function getUnitBoundaries(unitId: number): Promise<UnitBoundariesResponse> {
  return api.get<UnitBoundariesResponse>(`/units/${unitId}/boundaries`);
}

export async function setMyBoundaries(payload: {
  unit_id?: number | null;
  boundaries: Record<string, unknown>;
}): Promise<void> {
  await api.put('/units/my-boundaries', payload);
}
