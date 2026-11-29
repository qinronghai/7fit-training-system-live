const assert = require('node:assert/strict');

const NOW = new Date('2026-11-29T08:00:00.000Z');
const MEMBER_ID = 'd1000000-0000-4000-8000-000000000001';

function request(action, { method = 'GET', body, query = '' } = {}) {
  const headers = { authorization: 'Bearer valid' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new Request(`https://7fit.example/functions/v1/member-api?action=${action}${query}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function main() {
  const { createMemberApi } = await import('../supabase/functions/member-api/service.mjs');
  const { createDemoRepository, createDemoMembers } = await import('../js/member/demo-repository.mjs');
  const domain = await import('../supabase/functions/_shared/member-domain.mjs');
  const { repository } = createDemoRepository({ members: createDemoMembers(), sessions: [] });
  let ids = 0;
  const api = createMemberApi({
    auth: { async verify(header) { return { ok: header === 'Bearer valid' }; } },
    repository, now: () => NOW,
    createId: () => `e9000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  });
  const call = async (action, options) => {
    const response = await api(request(action, options));
    return { status: response.status, body: await response.json() };
  };

  // Profile details: saved, merged on partial updates, and validated.
  const saved = await call('save-member', { method: 'POST', body: { id: MEMBER_ID, profileDetails: { sex: 'F', age: 32, heightCm: 163, weightKg: 58.2, goals: ['减脂塑形', '臀腿塑形'], healthFlags: ['腰椎问题'], weeklySessions: 2 } } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.member.profileDetails, { schemaVersion: 1, sex: 'F', age: 32, heightCm: 163, weightKg: 58.2, goals: ['减脂塑形', '臀腿塑形'], healthFlags: ['腰椎问题'], weeklySessions: 2 });
  const merged = await call('save-member', { method: 'POST', body: { id: MEMBER_ID, profileDetails: { phone: '138 0000 0000', healthFlags: [] } } });
  assert.equal(merged.body.member.profileDetails.age, 32, 'a partial update keeps the other details');
  assert.deepEqual(merged.body.member.profileDetails.healthFlags, []);
  for (const bad of [{ sex: 'X' }, { age: 3 }, { heightCm: 400 }, { goals: 'x' }, { weeklySessions: 9 }, { phone: 'abc' }, { unknown: 1 }]) {
    const rejected = await call('save-member', { method: 'POST', body: { id: MEMBER_ID, profileDetails: bad } });
    assert.equal(rejected.status, 400, `rejects ${JSON.stringify(bad)}`);
  }

  // Body measurements: saved, listed newest first, and the newest weight updates the profile.
  const first = await call('save-body-measurement', { method: 'POST', body: { memberId: MEMBER_ID, measuredOn: '2026-11-20', weightKg: 58.2, bodyFatPct: 26.4, waistCm: 72, upperArmCm: 27 } });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const older = await call('save-body-measurement', { method: 'POST', body: { memberId: MEMBER_ID, measuredOn: '2026-10-08', weightKg: 59.8 } });
  assert.equal(older.status, 200);
  const listed = await call('list-body-measurements', { query: `&memberId=${MEMBER_ID}` });
  assert.deepEqual(listed.body.measurements.map(row => row.measuredOn), ['2026-11-20', '2026-10-08']);
  const member = await call('get-member', { query: `&memberId=${MEMBER_ID}` });
  assert.equal(member.body.member.profileDetails.weightKg, 58.2, 'an older weigh-in does not overwrite the newest weight');
  assert.equal((await call('save-body-measurement', { method: 'POST', body: { memberId: MEMBER_ID } })).status, 400, 'at least one value is required');
  assert.equal((await call('save-body-measurement', { method: 'POST', body: { memberId: MEMBER_ID, bodyFatPct: 90 } })).status, 400);
  assert.equal((await call('delete-body-measurement', { method: 'POST', body: { id: older.body.measurement.id } })).status, 200);
  assert.equal((await call('list-body-measurements', { query: `&memberId=${MEMBER_ID}` })).body.measurements.length, 1);

  // Training stats and action progress come from completed sessions.
  const item = (id, slotKey, actionId, sets, loadKg) => ({ id, phase: 'PRIMARY', slotKey, sortOrder: 0, completed: true, sets, loadKg, plannedActionId: actionId, plannedActionSnapshot: { schemaVersion: 1, actionId, name: actionId, pattern: 'X', level: 'T2', primaryMuscles: [], secondaryMuscles: [], equipment: null, stationId: null }, performedActionId: null, performedActionSnapshot: null });
  const session = (id, sessionDate, items) => ({ id, sessionDate, status: 'COMPLETED', completedAt: `${sessionDate}T10:00:00.000Z`, items });
  const context = domain.deriveMemberTrainingContext({ id: MEMBER_ID }, [
    session('s1', '2026-11-27', [item('a', 'A', 'squat', 3, 16), item('b', 'B', 'press', 3, 12), item('c', 'CORE', 'plank', 2, null)]),
    session('s2', '2026-11-20', [item('d', 'A', 'squat', 3, 14), item('e', 'D2', 'press', 2, 10)]),
    session('s3', '2026-10-20', [item('f', 'A', 'squat', 3, 12)]),
  ], { today: '2026-11-29', totalCompleted: 24 });
  assert.deepEqual(context.stats, { last4WeeksSessions: 2, thisMonthSessions: 2, setsByBucket: { lower: 6, upper: 5, support: 0, core: 2 }, totalCompletedSessions: 24 });
  const planned = domain.deriveMemberTrainingContext({ id: MEMBER_ID }, [
    session('p1', '2026-11-25', [{ ...item('g', 'A', 'squat', null, null), plannedPrescriptionSnapshot: { schemaVersion: 1, sets: null, rawText: '3组 × 12次左右' } },
      { ...item('h', 'CORE', 'plank', null, null), plannedPrescriptionSnapshot: { schemaVersion: 1, sets: null, rawText: '2–3组 × 30秒' } }]),
  ], { today: '2026-11-29' });
  assert.deepEqual(planned.stats.setsByBucket, { lower: 3, upper: 0, support: 0, core: 2 }, 'sets fall back to the planned text');
  assert.deepEqual(context.actionProgress.map(record => [record.actionId, record.points.map(point => point.loadKg)]), [['squat', [12, 14, 16]], ['press', [10, 12]]]);
  console.log('member_profile_v2_test: PASS');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
