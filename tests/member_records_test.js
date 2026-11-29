const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'member-v1', 'replaced-action-completed.json'), 'utf8'));
const NOW = new Date('2026-09-30T08:00:00.000Z');

function request(action, { method = 'GET', body, query = '' } = {}) {
  const headers = { authorization: 'Bearer valid' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  return new Request(`https://7fit.example/functions/v1/member-api?action=${action}${query}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function main() {
  const { createMemberApi } = await import('../supabase/functions/member-api/service.mjs');
  const { createDemoRepository, createDemoMembers } = await import('../js/member/demo-repository.mjs');
  const session = { ...fixture.session, revision: 2 };
  const { repository } = createDemoRepository({ members: createDemoMembers(), sessions: [{ session, items: structuredClone(fixture.items) }] });
  const api = createMemberApi({ auth: { async verify(header) { return { ok: header === 'Bearer valid' }; } }, repository, now: () => NOW });
  const call = async (action, options) => {
    const response = await api(request(action, options));
    return { status: response.status, body: await response.json() };
  };

  // Activity: last class and this month's count per member.
  const activity = await call('list-member-activity', { query: '&today=2026-09-30' });
  assert.equal(activity.status, 200);
  assert.deepEqual(activity.body.activity, [{ memberId: session.memberId, lastSessionDate: '2026-09-27', lastSessionTitle: session.sessionTitle, thisMonthSessions: 1 }]);
  assert.deepEqual((await call('list-member-activity', { query: '&today=2026-10-02' })).body.activity[0].thisMonthSessions, 0);

  // Amending a completed class: note, member summary and a recorded dose.
  const [first, second] = fixture.items;
  const amended = await call('amend-completed-session', { method: 'POST', body: {
    sessionId: session.id, expectedRevision: 2,
    patch: { coachNote: '下次试 18 kg', memberCopyText: '今天练得很好' },
    items: [{ id: first.id, loadKg: 18 }, { id: second.id, sets: 3, reps: '10/10/8', completed: true }],
  } });
  assert.equal(amended.status, 200, JSON.stringify(amended.body));
  assert.equal(amended.body.session.revision, 3);
  assert.equal(amended.body.session.coachNote, '下次试 18 kg');
  assert.equal(amended.body.items.find(item => item.id === first.id).loadKg, 18);
  assert.equal(amended.body.items.find(item => item.id === first.id).sets, 3, 'untouched fields stay');
  assert.equal(amended.body.items.find(item => item.id === second.id).reps, '10/10/8');

  assert.equal((await call('amend-completed-session', { method: 'POST', body: { sessionId: session.id, expectedRevision: 2, patch: { coachNote: 'x' } } })).status, 409, 'a stale revision is refused');
  assert.equal((await call('amend-completed-session', { method: 'POST', body: { sessionId: session.id, expectedRevision: 3, items: [{ id: first.id, loadKg: -1 }] } })).status, 400, 'invalid doses are refused');
  assert.equal((await call('amend-completed-session', { method: 'POST', body: { sessionId: session.id, expectedRevision: 3, items: [{ id: first.id, plannedActionId: 'x' }] } })).status, 400, 'only dose fields can change');
  assert.equal((await call('amend-completed-session', { method: 'POST', body: { sessionId: session.id, expectedRevision: 3, patch: { sessionDate: '2026-09-01' } } })).status, 400);
  console.log('member_records_test: PASS');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
