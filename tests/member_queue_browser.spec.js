const { test, expect } = require('@playwright/test');

const API = 'https://ynsodlyanpmixbbxblqh.supabase.co/functions/v1/member-api';
const MEMBER_ID = 'cc000000-0000-4000-8000-000000000001';

function localDate(offset = 0) {
  const now = new Date();
  now.setDate(now.getDate() + offset);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const id = n => `cd000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const planned = (n, title, sessionDate) => ({ id: id(n), memberId: MEMBER_ID, sessionDate, status: 'PLANNED', revision: 1, sessionTitle: title, templateKey: 'f111', levelSnapshot: 'L2', createdAt: `2026-11-0${n}T00:00:00Z` });

function item(sessionId, overrides = {}) {
  return { schemaVersion: 1, id: `ce000000-0000-4000-8000-${sessionId.slice(-12)}`, sessionId, phase: 'PRIMARY', slotKey: 'A', sortOrder: 0,
    plannedActionId: 'hake_shendun', plannedActionSnapshot: { schemaVersion: 1, actionId: 'hake_shendun', name: '哈克深蹲', pattern: '蹲', level: 'T3', primaryMuscles: [], secondaryMuscles: [], equipment: '哈克深蹲机', stationId: null },
    performedActionId: null, performedActionSnapshot: null, plannedPrescriptionSnapshot: { schemaVersion: 1, sets: 3, reps: 12, rir: null, restSeconds: null, tempo: null, loadPrescription: null, rawText: '3组 × 12次' },
    performedPrescription: null, sets: null, reps: null, loadKg: null, rir: null, rpe: null, completed: false, note: null, ...overrides };
}

async function mockApi(page, sessions) {
  const state = { sessions, updates: [], deletes: [], saved: [] };
  const member = { schemaVersion: 1, id: MEMBER_ID, displayName: '队列测试会员', status: 'ACTIVE', trainingLevel: 'L2', primaryGoal: null, archivedAt: null,
    trainingProfile: { schemaVersion: 1, experienceLevel: null, movementConstraints: [], preferredEquipment: [], notes: null }, profileDetails: { schemaVersion: 1 }, coachNotes: null, createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z' };
  await page.route(`${API}**`, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const action = url.searchParams.get('action');
    const body = request.method() === 'POST' ? request.postDataJSON() : null;
    const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (action === 'get-member') return respond({ member });
    if (action === 'list-members') return respond({ members: [member], counts: { ACTIVE: 1, ARCHIVED: 0, INACTIVE: 0 } });
    if (action === 'list-member-activity') return respond({ activity: [] });
    if (action === 'list-sessions') return respond({ sessions: state.sessions.slice().sort((a, b) => b.sessionDate.localeCompare(a.sessionDate)) });
    if (action === 'get-member-training-context') return respond({ context: { schemaVersion: 1, memberId: MEMBER_ID, displayName: member.displayName, trainingLevel: 'L2', lastCompletedSession: null, recentSessions: [], recentPatterns: [], recentActions: [], recentPrimaryMuscles: [], actionHistory: [], actionProgress: [], stats: { last4WeeksSessions: 0, thisMonthSessions: 0, totalCompletedSessions: 0, setsByBucket: { lower: 0, upper: 0, support: 0, core: 0 } } } });
    if (action === 'list-body-measurements') return respond({ measurements: [] });
    if (action === 'get-session') {
      const session = state.sessions.find(value => value.id === url.searchParams.get('sessionId'));
      return respond({ session, items: [item(session.id)] });
    }
    if (action === 'update-session') {
      const session = state.sessions.find(value => value.id === body.sessionId);
      if (session.revision !== body.expectedRevision) return respond({ error: 'stale_update' }, 409);
      state.updates.push(body);
      Object.assign(session, body.patch, { revision: session.revision + 1 });
      return respond({ session });
    }
    if (action === 'delete-planned-session') {
      state.deletes.push(body.sessionId);
      state.sessions = state.sessions.filter(value => value.id !== body.sessionId);
      return respond({ sessionId: body.sessionId, revision: body.expectedRevision + 1, status: 'DELETED', deleted: true });
    }
    if (action === 'save-planned-session') {
      state.saved.push(body.snapshot.session);
      state.sessions.push({ ...body.snapshot.session, status: 'PLANNED', revision: 1 });
      return respond({ sessionId: body.snapshot.session.id, revision: 1, status: 'PLANNED' });
    }
    return respond({ error: 'not_found' }, 404);
  });
  return state;
}

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  await page.addInitScript(() => localStorage.setItem('7fit_case_admin_session', JSON.stringify({ token: 'queue-test-token', expiresAt: '2099-01-01T00:00:00.000Z' })));
  await page.setViewportSize({ width: 390, height: 844 });
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

test('待上课 lists the queue in order and reorders, moves and deletes classes', async ({ page }) => {
  const state = await mockApi(page, [
    planned(1, '第 1/7 节｜下肢推 + 水平拉', '2090-06-01'), planned(2, '第 2/7 节｜下肢拉 + 垂直推', '2090-06-02'),
    planned(3, '第 3/7 节｜臀伸 + 垂直拉', '2090-06-03'), planned(4, '第 4/7 节｜单腿蹲 + 水平推', '2090-06-04'),
    planned(5, '第 5/7 节｜单腿拉 + 水平拉', '2090-06-05'), planned(6, '第 6/7 节｜下肢推 + 垂直拉', '2090-06-06'), planned(7, '第 7/7 节（复测）｜臀伸 + 水平推', '2090-06-07'),
  ]);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  const queue = page.locator('[data-member-queue]');
  await expect(page.locator('.mh-today h2')).toHaveText('第 1/7 节｜下肢推 + 水平拉（课包 1/7）');
  await expect(queue.locator('.mh-queue-list').first().locator('> li')).toHaveCount(5);
  await expect(queue.locator('[data-queue-rest] > summary')).toHaveText('还有 2 节');
  await expect(queue.locator('li').first()).toContainText('未定日期');
  await expect(queue.locator(`[data-queue-session="${id(1)}"] [data-queue-front]`)).toHaveCount(0);
  await expect(queue.locator(`[data-queue-session="${id(7)}"] [data-queue-end]`)).toHaveCount(0);

  await queue.locator(`[data-queue-down="${id(1)}"]`).click();
  await expect(page.locator('.mh-today h2')).toContainText('下肢拉 + 垂直推');
  expect(state.updates.map(update => [update.sessionId, update.patch.sessionDate])).toEqual([[id(1), '2090-06-02'], [id(2), '2090-06-01']]);

  await queue.locator(`[data-queue-session="${id(3)}"] .mh-queue-more summary`).click();
  await queue.locator(`[data-queue-end="${id(3)}"]`).click();
  await expect.poll(() => state.sessions.find(session => session.id === id(3)).sessionDate).toBe('2090-06-08');

  await queue.locator(`[data-queue-session="${id(4)}"] .mh-queue-more summary`).click();
  await queue.locator(`[data-queue-delete="${id(4)}"]`).click();
  await expect(queue.locator(`[data-queue-session="${id(4)}"]`)).toHaveCount(0);
  expect(state.deletes).toEqual([id(4)]);
});

test('an overdue class is flagged first and can be moved to the end or cancelled', async ({ page }) => {
  const state = await mockApi(page, [planned(1, '自由组合｜下肢推 + 水平拉', localDate(-3)), planned(2, '第 1/2 节｜臀伸 + 垂直拉', '2090-06-01')]);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  const card = page.locator('.mh-today');
  await expect(card).toHaveClass(/overdue/);
  await expect(card.locator('.vb-label')).toContainText('过期未上');
  await expect(card.locator('h2')).toHaveText('第 1/2 节｜下肢推 + 水平拉');
  await expect(card.getByRole('button', { name: '接着上' })).toBeVisible();
  await expect(card.locator('[data-member-plan-open]')).toBeVisible();
  await card.getByRole('button', { name: '移到最后' }).click();
  await expect(card).not.toHaveClass(/overdue/);
  await expect(card.locator('h2')).toContainText('臀伸 + 垂直拉');
  expect(state.updates[0]).toEqual({ sessionId: id(1), expectedRevision: 1, patch: { sessionDate: '2090-06-02' } });
  await expect(page.locator(`[data-queue-session="${id(1)}"] small`)).toContainText('未定日期');
});

test('再排一节 asks when to teach it and the package size is free from 1 to 30', async ({ page }) => {
  const state = await mockApi(page, [planned(1, '第 1/2 节｜臀伸 + 垂直拉', '2090-06-01'), planned(2, '第 2/2 节｜下肢推 + 水平拉', '2090-06-02')]);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  await page.locator('.mh-today [data-member-plan-open]').click();
  const plan = page.locator('[data-member-plan-dialog]');
  await expect(plan.locator('.plan-head h2')).toHaveText('再排一节');
  await expect(plan.locator('[data-plan-when="last"]')).toHaveAttribute('aria-pressed', 'true');
  await plan.locator('[data-plan-when="next"]').click();
  await expect(plan.locator('[data-plan-save]')).toHaveText('存为下一节');
  await plan.locator('[data-plan-save]').click();
  await expect(plan).not.toBeVisible();
  expect(state.saved[0].sessionDate).toBe('2090-05-31');
  await expect(page.locator('[data-member-queue] li').first()).not.toContainText('臀伸 + 垂直拉');

  await page.locator('[data-member-pack-open]').first().click();
  const input = plan.locator('[data-pack-size-input]');
  await input.fill('23');
  await input.press('Enter');
  await expect(plan.locator('.plan-rows li')).toHaveCount(23);
  const groups = plan.locator('.plan-groups b');
  const counts = await groups.allInnerTexts();
  expect(Number(counts[0].replace(/\D/g, '')) + Number(counts[1].replace(/\D/g, ''))).toBe(23);
  await plan.locator('[data-pack-size-step="1"]').click();
  await expect(plan.locator('.plan-rows li')).toHaveCount(24);
  await input.fill('99');
  await input.press('Enter');
  await expect(plan.locator('.plan-rows li')).toHaveCount(30);
  await expect(plan.locator('.plan-muted').first()).toContainText('接在已排的 3 节后面');
});

test('class mode carries set values forward, starts empty without history and swaps through the picker', async ({ page }) => {
  await mockApi(page, [planned(1, '自由组合｜下肢推 + 水平拉', localDate())]);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  await page.locator('.mh-today [data-class-mode-open]').click();
  const mode = page.locator('[data-class-mode]');
  const loads = mode.locator('[data-class-input="load"]');
  await expect(loads).toHaveCount(3);
  await expect(loads.first()).toHaveValue('');
  await expect(loads.first()).toHaveAttribute('placeholder', '填');
  await loads.first().fill('40');
  await loads.first().press('Enter');
  await expect(loads.nth(1)).toHaveValue('40');
  await expect(loads.nth(2)).toHaveValue('40');
  await mode.getByRole('button', { name: '第 1 组完成' }).click();
  await mode.getByRole('button', { name: '跳过' }).click();
  await loads.nth(1).fill('45');
  await loads.nth(1).press('Enter');
  await expect(loads.first()).toHaveValue('40');
  await expect(loads.nth(2)).toHaveValue('45');
  const reps = mode.locator('[data-class-input="reps"]');
  await reps.nth(1).fill('10');
  await reps.nth(1).press('Enter');
  await mode.getByRole('button', { name: '后面各组同上' }).click();
  await expect(reps.nth(2)).toHaveValue('10');

  await mode.locator('[data-class-swap-open]').click();
  const picker = page.locator('[data-action-picker]');
  await expect(picker.locator('[data-picker-tab="recommend"]')).toHaveAttribute('aria-selected', 'true');
  // Searching from 推荐 still finds actions outside the recommended list.
  await picker.locator('[data-picker-query]').fill('保加利亚');
  await expect(picker.locator('[data-picker-pick]').first()).toContainText('保加利亚分腿蹲');
  await picker.locator('[data-picker-query]').fill('');
  await picker.locator('[data-picker-tab="all"]').click();
  await picker.locator('[data-picker-query]').fill('罗马尼亚');
  await picker.locator('[data-picker-pick]').first().click();
  await expect(picker.locator('.picker-confirm')).toContainText('模式不同');
  await picker.locator('[data-picker-confirm]').click();
  await expect(picker).not.toBeVisible();
  await expect(mode.locator('.class-mode-action')).toContainText('罗马尼亚');
  await expect(mode.locator('[data-class-swap-open] small')).toContainText('计划是 哈克深蹲');
  await mode.locator('[data-class-swap-open]').click();
  await picker.locator('[data-picker-tab="recent"]').click();
  await expect(picker.locator('[data-picker-pick]')).toHaveCount(1);
  await picker.locator('[data-picker-restore]').click();
  await expect(mode.locator('.class-mode-action')).toHaveText('哈克深蹲');
});

test('leaving a page closes its full-screen panels and the list keeps its place', async ({ page }) => {
  await mockApi(page, [planned(1, '自由组合｜下肢推 + 水平拉', localDate())]);
  await page.goto('/#/coach/members');
  await page.locator('[data-member-row]').first().click();
  await page.locator('.mh-today [data-member-plan-open]').click();
  await expect(page.locator('[data-member-plan-dialog]')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-member-row]')).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.goto('/#/library');
  await page.locator('[data-library-part="背"]').click();
  await page.locator('[data-library-role="主项"]').click();
  const rows = page.locator('[data-search-result-kind="action"]');
  await expect(rows.first()).toBeVisible();
  for (const tags of await page.locator('.library-action-tags').allInnerTexts()) {
    expect(tags).toContain('背');
    expect(tags).toContain('主项');
  }
});
