const { test, expect } = require('@playwright/test');

const API = 'https://ynsodlyanpmixbbxblqh.supabase.co/functions/v1/member-api';
const MEMBER_ID = 'c7000000-0000-4000-8000-000000000001';

function localDate(offset = 0) {
  const now = new Date();
  now.setDate(now.getDate() + offset);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

async function mockApi(page, { flags = ['腰椎问题'], goals = ['臀腿塑形'] } = {}) {
  const state = { saved: [], updates: [], sessions: [
    { id: 'c8000000-0000-4000-8000-000000000001', memberId: MEMBER_ID, sessionDate: localDate(-2), status: 'COMPLETED', sessionTitle: '自由组合｜下肢推 + 水平推', templateKey: 'f111', revision: 2, createdAt: '2026-11-27T01:00:00Z' },
  ] };
  const member = {
    schemaVersion: 1, id: MEMBER_ID, displayName: '排课测试会员', status: 'ACTIVE', trainingLevel: 'L3', primaryGoal: goals.join('、'), archivedAt: null,
    trainingProfile: { schemaVersion: 1, experienceLevel: null, movementConstraints: [], preferredEquipment: [], notes: null },
    profileDetails: { schemaVersion: 1, goals, healthFlags: flags }, coachNotes: null, createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z',
  };
  await page.route(`${API}**`, async route => {
    const request = route.request();
    const action = new URL(request.url()).searchParams.get('action');
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    if (action === 'get-member') return respond({ member });
    if (action === 'list-sessions') return respond({ sessions: state.sessions.slice().sort((a, b) => b.sessionDate.localeCompare(a.sessionDate)) });
    if (action === 'get-member-training-context') return respond({ context: { schemaVersion: 1, memberId: MEMBER_ID, displayName: member.displayName, trainingLevel: 'L3', lastCompletedSession: null, recentSessions: [], recentPatterns: [], recentActions: [], recentPrimaryMuscles: [], actionHistory: [], actionProgress: [], stats: { last4WeeksSessions: 1, thisMonthSessions: 1, totalCompletedSessions: 1, setsByBucket: { lower: 0, upper: 0, support: 0, core: 0 } } } });
    if (action === 'list-body-measurements') return respond({ measurements: [] });
    if (action === 'save-planned-session') {
      const { snapshot } = request.postDataJSON();
      state.saved.push(snapshot.session);
      state.sessions.push({ ...snapshot.session, status: 'PLANNED', revision: 1 });
      return respond({ sessionId: snapshot.session.id, revision: 1, status: 'PLANNED' });
    }
    if (action === 'get-session') {
      const session = state.sessions.find(value => value.id === new URL(request.url()).searchParams.get('sessionId'));
      return respond({ session, items: [] });
    }
    if (action === 'update-session') {
      const body = request.postDataJSON();
      state.updates.push(body);
      const session = state.sessions.find(value => value.id === body.sessionId);
      Object.assign(session, body.patch, { revision: session.revision + 1 });
      return respond({ session });
    }
    return respond({ error: 'not_found' });
  });
  return state;
}

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('7fit_case_admin_session', JSON.stringify({ token: 'planner-test-token', expiresAt: '2099-01-01T00:00:00.000Z' })));
  await page.setViewportSize({ width: 390, height: 844 });
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

test('planning today rotates away from the last class, only reminds about health flags, then saves a full session', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  await page.locator('.mh-today [data-member-plan-open]').click();
  const plan = page.locator('[data-member-plan-dialog]');
  // Last class was 下肢推 + 水平推: today rotates away from both. Health flags are a reminder only.
  await expect(plan.locator('[data-plan-lower][aria-pressed="true"]')).toHaveText('下肢拉');
  await expect(plan.locator('[data-plan-upper][aria-pressed="true"]')).toHaveText(/拉/);
  await expect(plan.locator('.plan-reminder')).toContainText('腰椎问题');
  await expect(plan.locator('.plan-reminder')).toContainText('请自己斟酌');
  await expect(plan.locator('.plan-reasons')).not.toContainText('腰椎问题');
  await plan.locator('[data-plan-lower="single_leg_squat"]').click();
  await expect(plan.locator('.plan-card.lead h3')).toContainText('单腿蹲');
  await expect(plan.locator('.plan-slots li')).toHaveCount(8);
  await plan.locator('[data-plan-save]').click();
  await expect(plan).not.toBeVisible();
  expect(state.saved).toHaveLength(1);
  expect(state.saved[0].sessionDate).toBe(localDate());
  expect(state.saved[0].sessionTitle).toContain('单腿蹲');
  expect(state.saved[0].resolvedSessionSnapshot.memberDetails.warmups.length).toBeGreaterThan(0);
  await expect(page.locator('.mh-today h2')).toContainText('单腿蹲');
});

test('a package queues numbered classes in order and the next one takes the day it is started', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  await page.locator('.mh-today [data-member-pack-open]').click();
  const plan = page.locator('[data-member-plan-dialog]');
  await expect(plan.locator('.plan-head h2')).toHaveText('排一期课包');
  await plan.locator('[data-pack-size="8"]').click();
  await expect(plan.locator('.plan-rows li')).toHaveCount(8);
  // Member goals favour the hip side; moving one class to the knee side keeps the total.
  await expect(plan.locator('[data-pack-step="hip"]').first().locator('xpath=..')).toContainText('5 节');
  await plan.locator('[data-pack-step="knee"][data-pack-delta="1"]').click();
  await expect(plan.locator('[data-pack-step="knee"]').first().locator('xpath=..')).toContainText('4 节');
  await expect(plan.locator('[data-pack-step="hip"]').first().locator('xpath=..')).toContainText('4 节');
  await expect(plan.locator('.plan-rows li').last()).toContainText('复测');
  await expect(plan.locator('.plan-reminder')).toContainText('腰椎问题');
  await plan.locator('[data-pack-save]').click();
  await expect(plan).not.toBeVisible({ timeout: 20000 });
  expect(state.saved.map(session => session.sessionTitle.split('｜')[0])).toEqual(['第 1/8 节', '第 2/8 节', '第 3/8 节', '第 4/8 节', '第 5/8 节', '第 6/8 节', '第 7/8 节', '第 8/8 节（复测）']);
  // Undated queue slots: consecutive far-future placeholder days that only carry the order.
  const dates = state.saved.map(session => session.sessionDate);
  expect(dates[0]).toBe('2090-06-01');
  expect(dates.every((date, index) => index === 0 || Date.parse(date) - Date.parse(dates[index - 1]) === 86400000)).toBeTruthy();
  expect(state.saved.some(session => session.sessionTitle.includes('下肢拉')), 'health flags never remove patterns on their own').toBeTruthy();
  for (let index = 1; index < 8; index += 1) {
    const [lower] = state.saved[index].sessionTitle.split('｜')[1].split(' + ');
    const [previous] = state.saved[index - 1].sessionTitle.split('｜')[1].split(' + ');
    expect(lower).not.toBe(previous);
  }
  await expect(page.locator('.mh-today h2')).toContainText('第 1/8 节');
  await expect(page.locator('.mh-today .vb-label')).toContainText('共排了 8 节');
  await expect(page.locator('[data-member-queue] li')).toHaveCount(8);
  await expect(page.locator('[data-member-queue] li').first()).toContainText('未定日期');

  // Class 2 is dated tomorrow; starting it today moves it to today.
  const second = state.sessions.find(session => session.sessionTitle.startsWith('第 2/8 节'));
  await page.evaluate(id => window.V14MemberClassMode.open(id), second.id);
  await expect.poll(() => state.updates.length).toBe(1);
  expect(state.updates).toEqual([{ sessionId: second.id, expectedRevision: 1, patch: { sessionDate: localDate() } }]);
});

test('the fat-loss preset favours two-leg lifts and member goals with 减脂 pick it by default', async ({ page }) => {
  const state = await mockApi(page, { flags: [], goals: ['减脂减重'] });
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  await page.locator('.mh-today [data-member-pack-open]').click();
  const plan = page.locator('[data-member-plan-dialog]');
  await expect(plan.locator('[data-pack-preset="member"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(plan.locator('.plan-muted').nth(1)).toContainText('减脂 → 大肌群双腿动作多一点');
  await expect(plan.locator('.plan-split')).toContainText('膝主导：下肢推 4、单腿蹲 1');
  await plan.locator('[data-pack-preset="even"]').click();
  await expect(plan.locator('.plan-split')).toContainText('膝主导：下肢推 3、单腿蹲 2');
  await plan.locator('[data-pack-preset="fatloss"]').click();
  await expect(plan.locator('[data-pack-preset="fatloss"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(plan.locator('.plan-muted').nth(1)).toContainText('课后有氧建议 30 分钟以上');
  await expect(plan.locator('.plan-split')).toContainText('髋主导：下肢拉 2、臀伸 2、单腿拉 1');
  await plan.locator('[data-pack-save]').click();
  await expect(plan).not.toBeVisible({ timeout: 20000 });
  const lower = state.saved.map(session => session.sessionTitle.split('｜')[1].split(' + ')[0]);
  expect(lower.filter(mode => mode.startsWith('单腿')).length).toBe(2);
});

test('pattern helpers read real class titles', async ({ page }) => {
  await page.goto('/#/coach');
  const result = await page.evaluate(() => [
    window.V14MemberPlanner.patternsOf({ sessionTitle: '自由组合｜单腿拉 + 垂直推' }),
    window.V14MemberPlanner.patternsOf({ sessionTitle: 'F111-06｜下肢推 + 水平推 + 支撑' }),
    window.V14MemberPlanner.scale({ knee: 4, hip: 6, pull: 6, push: 4 }, 15),
  ]);
  expect(result).toEqual([
    { lower: 'single_leg_hinge', upper: 'vertical_push' },
    { lower: 'squat', upper: 'horizontal_push' },
    { knee: 6, hip: 9, pull: 9, push: 6 },
  ]);
});
