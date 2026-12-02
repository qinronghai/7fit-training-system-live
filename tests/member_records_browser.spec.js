const { test, expect } = require('@playwright/test');

const API = 'https://ynsodlyanpmixbbxblqh.supabase.co/functions/v1/member-api';
const ACTIVE = 'c9000000-0000-4000-8000-000000000001';
const STALE = 'c9000000-0000-4000-8000-000000000002';
const NEW = 'c9000000-0000-4000-8000-000000000003';
const SESSION_ID = 'ca000000-0000-4000-8000-000000000001';
const ITEM_ID = 'cb000000-0000-4000-8000-000000000001';

function localDate(offset = 0) {
  const now = new Date();
  now.setDate(now.getDate() + offset);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function member(id, displayName) {
  return { schemaVersion: 1, id, displayName, status: 'ACTIVE', trainingLevel: 'L2', primaryGoal: '减脂塑形', archivedAt: null,
    trainingProfile: { schemaVersion: 1, experienceLevel: null, movementConstraints: [], preferredEquipment: [], notes: null },
    profileDetails: { schemaVersion: 1 }, coachNotes: null, createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z' };
}

async function mockApi(page) {
  const state = { amends: [], members: [member(NEW, '甲新会员'), member(STALE, '乙很久没来'), member(ACTIVE, '丙常来会员')] };
  state.session = { id: SESSION_ID, memberId: ACTIVE, sessionDate: localDate(-2), status: 'COMPLETED', revision: 4, sessionTitle: '自由组合｜下肢推 + 水平推', templateKey: 'f111', levelSnapshot: 'L2', coachNote: null, memberCopyText: null, completedAt: '2026-11-28T10:00:00Z', createdAt: '2026-11-28T08:00:00Z' };
  state.items = [{ schemaVersion: 1, id: ITEM_ID, sessionId: SESSION_ID, phase: 'PRIMARY', slotKey: 'A', sortOrder: 0,
    plannedActionId: 'goblet', plannedActionSnapshot: { schemaVersion: 1, actionId: 'goblet', name: '高脚杯深蹲', pattern: '蹲', level: 'T2', primaryMuscles: [], secondaryMuscles: [], equipment: '哑铃', stationId: null },
    performedActionId: null, performedActionSnapshot: null, plannedPrescriptionSnapshot: { schemaVersion: 1, sets: 3, reps: 12, rir: null, restSeconds: null, tempo: null, loadPrescription: null, rawText: '3组 × 12次' },
    performedPrescription: null, sets: 3, reps: '12', loadKg: 16, rir: null, rpe: null, completed: true, note: null }];
  await page.route(`${API}**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const action = url.searchParams.get('action');
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    if (action === 'list-members') return respond({ members: state.members, counts: { ACTIVE: 3, ARCHIVED: 0, INACTIVE: 0 } });
    if (action === 'list-member-activity') return respond({ activity: [
      { memberId: STALE, lastSessionDate: localDate(-20), lastSessionTitle: '自由组合｜臀伸 + 垂直拉', thisMonthSessions: 0 },
      { memberId: ACTIVE, lastSessionDate: localDate(-2), lastSessionTitle: 'F111-06｜下肢推 + 水平推 + 支撑', thisMonthSessions: 5 },
    ] });
    if (action === 'get-member') return respond({ member: state.members.find(value => value.id === url.searchParams.get('memberId')) });
    if (action === 'list-sessions') return respond({ sessions: [state.session] });
    if (action === 'get-session') return respond({ session: state.session, items: state.items });
    if (action === 'get-member-training-context') return respond({ context: { schemaVersion: 1, memberId: ACTIVE, displayName: '丙常来会员', trainingLevel: 'L2',
      lastCompletedSession: { id: SESSION_ID, sessionDate: state.session.sessionDate, sessionTitle: state.session.sessionTitle, templateKey: 'f111', completedAt: state.session.completedAt, sessionsAgo: 0 },
      recentSessions: [], recentPatterns: [], recentActions: [], recentPrimaryMuscles: [], actionHistory: [],
      actionProgress: [{ actionId: 'goblet', actionNameSnapshot: '高脚杯深蹲', points: [{ sessionDate: '2026-11-13', loadKg: 12 }, { sessionDate: '2026-11-20', loadKg: 14 }, { sessionDate: localDate(-2), loadKg: 16 }] }],
      stats: { last4WeeksSessions: 1, thisMonthSessions: 5, totalCompletedSessions: 9, setsByBucket: { lower: 3, upper: 0, support: 0, core: 0 } } } });
    if (action === 'list-body-measurements') return respond({ measurements: [] });
    if (action === 'amend-completed-session') {
      const body = request.postDataJSON();
      state.amends.push(body);
      if (body.patch) Object.assign(state.session, body.patch);
      for (const item of body.items || []) Object.assign(state.items.find(value => value.id === item.id), item);
      state.session.revision += 1;
      return respond({ session: state.session, items: state.items });
    }
    return respond({ error: 'not_found' });
  });
  return state;
}

test.beforeEach(async ({ page, context }) => {
  page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => localStorage.setItem('7fit_case_admin_session', JSON.stringify({ token: 'records-test-token', expiresAt: '2099-01-01T00:00:00.000Z' })));
  await page.setViewportSize({ width: 390, height: 844 });
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

test('the member list puts recent members first and flags members away for over two weeks', async ({ page }) => {
  await mockApi(page);
  await page.goto('/#/coach/members');
  const cards = page.locator('[data-member-row]');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText('丙常来会员');
  await expect(cards.nth(0).locator('.member-card-activity')).toHaveText('2 天前 · 下肢推 + 水平推 · 本月 5 节');
  await expect(cards.nth(1)).toContainText('乙很久没来');
  await expect(cards.nth(1).locator('.member-card-activity')).toHaveText('20 天没来臀伸 + 垂直拉');
  await expect(cards.nth(2).locator('.member-card-activity')).toHaveText('还没上过课');
  await page.locator('[data-member-search]').fill('甲');
  await expect(cards).toHaveCount(3);
});

test('a completed class can be amended, noted and summarised for the member', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(`/#/coach/members/${ACTIVE}`);
  await page.locator('.member-record-link').click();
  const detail = page.locator('[data-member-session-detail]');
  await expect(detail.locator('.record-tiles')).toContainText('1 / 1');
  await detail.locator('[data-record-amend-open]').click();
  await detail.locator('[data-record-amend] input[name="loadKg"]').fill('18');
  await detail.locator('[data-record-amend] input[name="reps"]').fill('12/12/10');
  await detail.locator('[data-record-amend] button[type="submit"]').click();
  await expect(detail.locator('.member-session-item').first()).toContainText('18 kg');
  expect(state.amends[0]).toEqual({ sessionId: SESSION_ID, expectedRevision: 4, items: [{ id: ITEM_ID, reps: '12/12/10', loadKg: 18 }] });

  await detail.locator('[data-record-note]').fill('下次试 20 kg');
  await detail.locator('[data-record-note-save]').click();
  await expect(detail.locator('[data-record-note-status]')).toHaveText('备注已保存');
  expect(state.amends[1]).toEqual({ sessionId: SESSION_ID, expectedRevision: 5, patch: { coachNote: '下次试 20 kg' } });

  await expect(detail.locator('[data-record-summary]')).toHaveValue(/丙常来会员，今天练得很好！/);
  await detail.locator('[data-record-copy]').click();
  await expect(detail.locator('[data-record-summary-status]')).toHaveText('已复制，去微信粘贴');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('高脚杯深蹲 3 组 × 18 kg × 12/12/10 次');
  await expect.poll(() => state.amends.length).toBe(3);
  expect(state.amends[2].patch.memberCopyText).toContain('丙常来会员');
});

test('training records show pattern coverage, load progress and filtered classes', async ({ page }) => {
  await mockApi(page);
  await page.goto(`/#/coach/members/${ACTIVE}`);
  await page.locator('[data-member-history-open]').click();
  const history = page.locator('[data-member-history-dialog]');
  await expect(history.locator('.history-top p')).toContainText('9 节');
  await expect(history.locator('.history-cover li').filter({ hasText: '下肢推' })).toContainText('1 次');
  await expect(history.locator('.history-cover li').filter({ hasText: '臀伸' })).toContainText('该练了');
  await expect(history.locator('.history-figure')).toContainText('16');
  await expect(history.locator('.history-figure')).toContainText('+4 kg');
  await history.locator('[data-history-filter="CANCELLED"]').click();
  await expect(history.locator('.history-row')).toHaveCount(0);
  await history.locator('[data-history-filter="ALL"]').click();
  await history.locator('.history-row').first().click();
  await expect(page.locator('[data-member-session-detail] .record-tiles')).toBeVisible();
});

test('the last completed class summary can be copied in one tap from the member home', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(`/#/coach/members/${ACTIVE}`);
  await page.locator('[data-copy-last-summary]').click();
  await expect(page.locator('[data-last-summary-status]')).toHaveText('已复制，去微信粘贴');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('高脚杯深蹲 3 组 × 16 kg × 12 次');
  await expect.poll(() => state.amends.length).toBe(1);
});
