'use client';

import { useCallback, useEffect, useState } from 'react';
import ProtectedRoute from '@/components/ProtectedRoute';
import AppHeader from '@/components/AppHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { HeartHandshake, Pause, Play, ShieldAlert, UserPlus, Users } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useToast } from '@/lib/hooks/use-toast';
import { searchUsers } from '@/lib/api/profile';
import {
  UNIT_TYPES,
  UNIT_TYPE_LABELS,
  UNIT_STATUS_LABELS,
  SEEKING_TARGETS,
  SEEKING_TARGET_LABELS,
  memberSummaries,
  unitDisplayName,
  myMembership,
  needsMyConsent,
  canInvite,
  outstandingAcceptances,
  type Unit,
  type UnitType,
  type SeekingTarget,
} from '@/lib/units';
import {
  getMyUnits,
  createUnit,
  inviteToUnit,
  respondToInvitation,
  attestMembershipConsent,
  attestReformationConsent,
  pauseUnit,
  unpauseUnit,
  withdrawFromUnit,
  updateUnitSeeking,
  getUnitBoundaries,
  setMyBoundaries,
  type UnitInvitationInboxItem,
  type UnitBoundariesResponse,
} from '@/lib/api/units';

function errMsg(err: unknown): string {
  const anyErr = err as any;
  return (
    anyErr?.response?.data?.message ||
    anyErr?.data?.message ||
    anyErr?.message ||
    'Something went wrong'
  );
}

export default function UnitsPage() {
  return (
    <ProtectedRoute>
      <UnitsPageContent />
    </ProtectedRoute>
  );
}

function UnitsPageContent() {
  const { user, token } = useAuth();
  const { success, error, ToastContainer } = useToast();
  const myId = user?.id ? Number(user.id) : 0;

  const [loading, setLoading] = useState(true);
  const [units, setUnits] = useState<Unit[]>([]);
  const [invitations, setInvitations] = useState<UnitInvitationInboxItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Create form
  const [newType, setNewType] = useState<UnitType>('couple');
  const [newName, setNewName] = useState('');
  const [newBio, setNewBio] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await getMyUnits();
      setUnits(data.units);
      setInvitations(data.invitations);
      setSelectedId((prev) => prev ?? (data.units[0]?.id ?? null));
    } catch (err) {
      error(`Could not load your units: ${errMsg(err)}`);
    } finally {
      setLoading(false);
    }
  }, [error]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = units.find((u) => u.id === selectedId) ?? null;

  const handleCreate = async () => {
    setCreating(true);
    try {
      const unit = await createUnit({
        unit_type: newType,
        display_name: newName.trim() || undefined,
        bio: newBio.trim() || undefined,
      });
      success('Unit created — invite your partner(s); it forms when every member consents.');
      setNewName('');
      setNewBio('');
      await load();
      setSelectedId(unit.id);
    } catch (err) {
      error(`Could not create the unit: ${errMsg(err)}`);
    } finally {
      setCreating(false);
    }
  };

  const handleRespond = async (invitationId: number, decision: 'accept' | 'decline') => {
    try {
      await respondToInvitation(invitationId, decision);
      if (decision === 'accept') {
        success('Acceptance recorded — the unit forms when every member has accepted.');
      }
      // A decline simply makes the invitation go away — for everyone.
      await load();
    } catch (err) {
      error(`Could not record your response: ${errMsg(err)}`);
    }
  };

  return (
    <div className="min-h-screen bg-muted dark:bg-background">
      <ToastContainer />
      <AppHeader title="Relationship Units" />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="rounded-2xl bg-pink-100 p-3 text-pink-600 dark:bg-pink-900/30 dark:text-pink-300">
              <HeartHandshake className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-foreground">Relationship Units</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Couples, triads, quads and groups as real units: every member joins from their own
                account, the unit exists only while every member consents to it, and any member can
                pause or withdraw at any time — no one can be removed by anyone else.
              </p>
            </div>
          </div>
        </section>

        {invitations.length > 0 && (
          <Card>
            <CardContent className="p-6 space-y-4">
              <h2 className="text-lg font-semibold">Invitations awaiting a decision</h2>
              {invitations.map((inv) => (
                <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
                  <div className="text-sm">
                    {inv.is_invitee ? (
                      <span>
                        <strong>{inv.invited_by.display_name || inv.invited_by.name || 'A member'}</strong> invited you to join{' '}
                        <strong>{inv.unit.display_name || UNIT_TYPE_LABELS[inv.unit.unit_type]}</strong>.
                        It forms only if every member agrees — including you.
                      </span>
                    ) : (
                      <span>
                        Invitation to <strong>{inv.invitee.display_name || inv.invitee.name || 'a member'}</strong> to join{' '}
                        <strong>{inv.unit.display_name || UNIT_TYPE_LABELS[inv.unit.unit_type]}</strong> — every member must accept.
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void handleRespond(inv.id, 'accept')}>
                      Accept
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void handleRespond(inv.id, 'decline')}>
                      Decline
                    </Button>
                  </div>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                Declining simply removes the invitation — nobody is notified of a rejection.
              </p>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <div className="space-y-6">
            <Card>
              <CardContent className="p-6 space-y-3">
                <h2 className="text-lg font-semibold flex items-center gap-2">
                  <Users className="h-5 w-5" /> Your units
                </h2>
                {loading && <p className="text-sm text-muted-foreground">Loading…</p>}
                {!loading && units.length === 0 && (
                  <p className="text-sm text-muted-foreground">You are not part of a unit yet. Create one below.</p>
                )}
                {units.map((unit) => (
                  <button
                    key={unit.id}
                    onClick={() => setSelectedId(unit.id)}
                    className={`w-full rounded-xl border p-3 text-left text-sm ${
                      unit.id === selectedId ? 'border-pink-400 bg-pink-50 dark:bg-pink-950/30' : 'border-border'
                    }`}
                  >
                    <div className="font-medium">{unitDisplayName(unit)}</div>
                    <div className="text-xs text-muted-foreground">
                      {UNIT_TYPE_LABELS[unit.unit_type]} · {UNIT_STATUS_LABELS[unit.status]}
                    </div>
                  </button>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6 space-y-3">
                <h2 className="text-lg font-semibold">Start a unit</h2>
                <label className="block text-sm">
                  Type
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as UnitType)}
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2"
                  >
                    {UNIT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {UNIT_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  Display name (optional)
                  <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Defaults to members' names" />
                </label>
                <label className="block text-sm">
                  Bio (optional)
                  <Input value={newBio} onChange={(e) => setNewBio(e.target.value)} placeholder="A line about the unit" />
                </label>
                <Button onClick={() => void handleCreate()} disabled={creating} className="w-full">
                  {creating ? 'Creating…' : 'Create unit'}
                </Button>
              </CardContent>
            </Card>
          </div>

          <div>
            {selected ? (
              <UnitDetail key={selected.id} unit={selected} myId={myId} token={token} onChanged={load} />
            ) : (
              <Card>
                <CardContent className="p-6 text-sm text-muted-foreground">
                  Select a unit to see its members, invitations, boundaries, and controls.
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function UnitDetail({
  unit,
  myId,
  token,
  onChanged,
}: {
  unit: Unit;
  myId: number;
  token: string | null;
  onChanged: () => Promise<void>;
}) {
  const { success, error, ToastContainer } = useToast();
  const me = myMembership(unit, myId);
  const summaries = memberSummaries(unit);
  const iNeedConsent = needsMyConsent(unit, myId);
  const iCanInvite = canInvite(unit, myId);

  const [busy, setBusy] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  // Invite search
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Array<{ id: number; label: string }>>([]);

  // Seeking editor
  const [seeks, setSeeks] = useState<SeekingTarget[]>(unit.seeking_config?.seeks ?? ['individuals', 'units']);
  const [seekNote, setSeekNote] = useState(unit.seeking_config?.note ?? '');

  // Boundaries editor
  const [boundariesData, setBoundariesData] = useState<UnitBoundariesResponse | null>(null);
  const [hardLimits, setHardLimits] = useState('');
  const [maxDistance, setMaxDistance] = useState('');
  const [allowOvernight, setAllowOvernight] = useState(true);
  const [boundaryScope, setBoundaryScope] = useState<'unit' | 'global'>('unit');

  const act = async (fn: () => Promise<unknown>, okTitle: string, okBody?: string) => {
    setBusy(true);
    try {
      await fn();
      success(okBody ? `${okTitle} — ${okBody}` : okTitle);
      await onChanged();
    } catch (err) {
      error(`That did not work: ${errMsg(err)}`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    getUnitBoundaries(unit.id)
      .then((data) => {
        if (!cancelled) setBoundariesData(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [unit.id, unit.consent_version, unit.status]);

  const runSearch = async () => {
    if (!token || query.trim().length < 2) return;
    try {
      const found = await searchUsers(token, query.trim());
      setResults(
        (found as any[]).map((u) => ({
          id: Number(u.id),
          label: u.profile?.display_name || u.display_name || u.name || `Member #${u.id}`,
        })),
      );
    } catch (err) {
      error(`Search failed: ${errMsg(err)}`);
    }
  };

  const saveBoundaries = async () => {
    const boundaries: Record<string, unknown> = {
      hard_limits: hardLimits.split('\n').map((s) => s.trim()).filter(Boolean),
      allow_overnight_guests: allowOvernight,
    };
    if (maxDistance.trim()) boundaries.max_distance_km = Number(maxDistance);
    await act(
      () => setMyBoundaries({ unit_id: boundaryScope === 'unit' ? unit.id : null, boundaries }),
      'Boundaries saved',
      'The unit\u2019s effective boundaries are always the most restrictive across members.',
    );
    const data = await getUnitBoundaries(unit.id).catch(() => null);
    if (data) setBoundariesData(data);
  };

  return (
    <Card>
      <ToastContainer />
      <CardContent className="p-6 space-y-6">
        <div>
          <h2 className="text-2xl font-bold">{unitDisplayName(unit)}</h2>
          <p className="text-sm text-muted-foreground">
            {UNIT_TYPE_LABELS[unit.unit_type]} · {UNIT_STATUS_LABELS[unit.status]} · consent version {unit.consent_version}
          </p>
          {unit.bio && <p className="mt-2 text-sm">{unit.bio}</p>}
        </div>

        {iNeedConsent && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:bg-amber-950/30">
            <strong>Your consent is needed.</strong> This unit&rsquo;s terms changed (membership or seeking),
            so it is not active until every member confirms at the current version.
            <div className="mt-3">
              <Button size="sm" disabled={busy} onClick={() => void act(() => attestMembershipConsent(unit.id), 'Consent recorded')}>
                Confirm my membership
              </Button>
            </div>
          </div>
        )}

        {unit.status === 'dissolving' && me && (me.membership_state === 'active' || me.membership_state === 'paused') && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm dark:bg-red-950/30">
            <strong>A member withdrew.</strong> The unit dissolves unless every remaining member
            consents to re-form it at the new version.
            <div className="mt-3">
              <Button size="sm" disabled={busy} onClick={() => void act(() => attestReformationConsent(unit.id), 'Re-formation consent recorded')}>
                Consent to re-form
              </Button>
            </div>
          </div>
        )}

        <section className="space-y-2">
          <h3 className="font-semibold">Members</h3>
          {/* Every member is listed — a unit is never shown through one representative. */}
          <ul className="space-y-2">
            {summaries.map((m) => (
              <li key={m.user_id} className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">
                <span>
                  <strong>{m.label}</strong>
                  {m.role === 'founder' && <span className="text-muted-foreground"> · founder</span>}
                </span>
                <span className="text-xs text-muted-foreground">
                  {m.state_label}
                  {!m.has_current_consent && (m.state === 'active' || m.state === 'paused') && ' · consent outstanding'}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {unit.pending_invitations.length > 0 && (
          <section className="space-y-2">
            <h3 className="font-semibold">Pending invitations</h3>
            {unit.pending_invitations.map((inv) => {
              const outstanding = outstandingAcceptances(unit, inv);
              return (
                <div key={inv.id} className="rounded-xl border border-border p-3 text-sm">
                  Inviting member #{inv.invitee_user_id} —{' '}
                  {outstanding.length === 0
                    ? 'everyone has accepted'
                    : `waiting on: ${outstanding.map((m) => m.label).join(', ')}`}
                </div>
              );
            })}
          </section>
        )}

        {iCanInvite && (
          <section className="space-y-2">
            <h3 className="font-semibold flex items-center gap-2">
              <UserPlus className="h-4 w-4" /> Invite a member
            </h3>
            <div className="flex gap-2">
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search existing accounts by name" />
              <Button variant="outline" onClick={() => void runSearch()}>
                Search
              </Button>
            </div>
            {results.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-xl border border-border p-3 text-sm">
                <span>{r.label}</span>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void act(() => inviteToUnit(unit.id, r.id), 'Invitation sent', 'It resolves only when every member accepts — including them.')
                  }
                >
                  Invite
                </Button>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              Invitations go only to existing accounts, and joining always happens in the invitee&rsquo;s own session.
            </p>
          </section>
        )}

        <section className="space-y-3">
          <h3 className="font-semibold">What this unit is seeking</h3>
          <div className="flex flex-wrap gap-4 text-sm">
            {SEEKING_TARGETS.map((t) => (
              <label key={t} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={seeks.includes(t)}
                  onChange={(e) =>
                    setSeeks((prev) => (e.target.checked ? [...prev, t] : prev.filter((s) => s !== t)))
                  }
                />
                {SEEKING_TARGET_LABELS[t]}
              </label>
            ))}
          </div>
          <Input value={seekNote} onChange={(e) => setSeekNote(e.target.value)} placeholder="Note (optional)" />
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !me || me.membership_state !== 'active'}
            onClick={() =>
              void act(
                () => updateUnitSeeking(unit.id, { seeks, configurations: unit.seeking_config?.configurations ?? [], note: seekNote }),
                'Seeking updated',
                'Tightening applies at once. Loosening asks every member to re-confirm.',
              )
            }
          >
            Save seeking
          </Button>
        </section>

        <section className="space-y-3">
          <h3 className="font-semibold flex items-center gap-2">
            <ShieldAlert className="h-4 w-4" /> Boundaries
          </h3>
          {boundariesData && (
            <div className="rounded-xl bg-muted p-3 text-sm">
              <div>
                <strong>Effective for the unit</strong> (most restrictive across members):{' '}
                {boundariesData.effective.hard_limits.length > 0
                  ? `hard limits — ${boundariesData.effective.hard_limits.join(', ')}`
                  : 'no hard limits stated'}
                {typeof boundariesData.effective.max_distance_km === 'number' &&
                  ` · within ${boundariesData.effective.max_distance_km} km`}
              </div>
            </div>
          )}
          <label className="block text-sm">
            My hard limits (one per line)
            <textarea
              value={hardLimits}
              onChange={(e) => setHardLimits(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2"
              rows={3}
              placeholder={'no_smoking\nno_alcohol'}
            />
          </label>
          <div className="flex flex-wrap items-end gap-4 text-sm">
            <label className="block">
              Max distance (km)
              <Input value={maxDistance} onChange={(e) => setMaxDistance(e.target.value)} inputMode="numeric" placeholder="Any" />
            </label>
            <label className="flex items-center gap-2 pb-2">
              <input type="checkbox" checked={allowOvernight} onChange={(e) => setAllowOvernight(e.target.checked)} />
              Overnight guests OK
            </label>
            <label className="block">
              Applies to
              <select
                value={boundaryScope}
                onChange={(e) => setBoundaryScope(e.target.value as 'unit' | 'global')}
                className="mt-1 rounded-md border border-border bg-background px-3 py-2"
              >
                <option value="unit">This unit</option>
                <option value="global">All my units (default)</option>
              </select>
            </label>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void saveBoundaries()}>
              Save my boundaries
            </Button>
          </div>
        </section>

        {me && unit.status !== 'dissolved' && me.membership_state !== 'withdrawn' && (
          <section className="flex flex-wrap gap-2 border-t border-border pt-4">
            {me.membership_state === 'active' && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => pauseUnit(unit.id), 'Unit paused', 'Only you can unpause yourself.')}>
                <Pause className="mr-1 h-4 w-4" /> Pause my membership
              </Button>
            )}
            {me.membership_state === 'paused' && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => unpauseUnit(unit.id), 'Unit unpaused')}>
                <Play className="mr-1 h-4 w-4" /> Unpause myself
              </Button>
            )}
            {!confirmWithdraw ? (
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => setConfirmWithdraw(true)}>
                Withdraw from this unit
              </Button>
            ) : (
              <>
                <span className="w-full text-sm text-muted-foreground">
                  Withdrawing revokes your membership consent. A two-member unit dissolves; a larger unit
                  dissolves unless every remaining member consents to re-form it. This cannot be undone.
                </span>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void act(() => withdrawFromUnit(unit.id), 'Withdrawn')}
                >
                  Confirm withdrawal
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmWithdraw(false)}>
                  Keep my membership
                </Button>
              </>
            )}
          </section>
        )}
      </CardContent>
    </Card>
  );
}
