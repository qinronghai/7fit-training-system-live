const { test, expect } = require('@playwright/test');

const API = 'https://ynsodlyanpmixbbxblqh.supabase.co/functions/v1/member-api';
const MEMBER_ID = 'c1000000-0000-4000-8000-000000000001';
const SESSION_ID = 'c2000000-0000-4000-8000-000000000001';
const PREP_ID = 'c3000000-0000-4000-8000-000000000001';
const MAIN_ID = 'c3000000-0000-4000-8000-000000000002';
const CORE_ID = 'c3000000-0000-4000-8000-000000000003';

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function snapshot(actionId, name, pattern, equipment) {
  return { schemaVersion: 1, actionId, name, pattern, level: 'T2', primaryMuscles: [], secondaryMuscles: [], equipment, stationId: null };
}

function prescription(rawText, sets, reps) {
  return { schemaVersion: 1, sets, reps, rir: null, restSeconds: null, tempo: null, loadPrescription: null, rawText };
}

function plannedItem(id, phase, slotKey, sortOrder, action, dose) {
  return {
    schemaVersion: 1, id, sessionId: SESSION_ID, phase, slotKey, sortOrder,
    plannedActionId: action.actionId, plannedActionSnapshot: action,
    performedActionId: null, performedActionSnapshot: null,
    plannedPrescriptionSnapshot: dose, performedPrescription: null,
    sets: null, reps: null, loadKg: null, rir: null, rpe: null, completed: false, note: null,
  };
}

async function mockApi(page) {
  const state = { completions: [] };
  const session = {
    id: SESSION_ID, memberId: MEMBER_ID, sessionDate: localDate(), status: 'PLANNED', revision: 3,
    templateKey: 'f111', sessionTitle: '上课模式测试课', schemaVersion: 1,
    createdAt: '2026-11-29T01:00:00.000Z', updatedAt: '2026-11-29T01:00:00.000Z', completedAt: null,
  };
  // Saved order puts the warm-up last; class mode must still start with it.
  const items = [
    plannedItem(MAIN_ID, 'PRIMARY', 'B', 0, snapshot('wotu_xiong_tui', '哑铃卧推', '水平推', '哑铃 + 哑铃架 + 平凳'), prescription('2组 × 10次', 2, 10)),
    plannedItem(CORE_ID, 'CORE', 'CORE', 1, snapshot('core-hold', '平板支撑', '核心模式', '自重 / 垫子'), prescription('2组 × 30秒', 2, null)),
    plannedItem(PREP_ID, 'PREP', 'PREP:MOB-U', 2, snapshot('prep-band', '弹力带水平拉开', '热身', '弹力带'), prescription('1组 × 8次', 1, 8)),
  ];
  await page.route(`${API}**`, async route => {
    const request = route.request();
    const action = new URL(request.url()).searchParams.get('action');
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    if (action === 'get-member') {
      return respond({ member: { id: MEMBER_ID, displayName: '上课测试会员', status: 'ACTIVE', trainingLevel: 'L2', archivedAt: null, trainingProfile: { movementConstraints: ['肩前侧不适'], preferredEquipment: [] } } });
    }
    if (action === 'list-body-measurements') return respond({ measurements: [] });
    if (action === 'get-member-training-context') {
      return respond({ context: { schemaVersion: 1, memberId: MEMBER_ID, displayName: '上课测试会员', trainingLevel: 'L2', lastCompletedSession: null, recentSessions: [], recentPatterns: [], recentActions: [], recentPrimaryMuscles: [],
        actionHistory: [{ actionId: 'wotu_xiong_tui', sessionDate: '2026-11-20', sets: 3, reps: '10', loadKg: 16 }] } });
    }
    if (action === 'list-sessions') return respond({ sessions: state.completions.length ? [] : [session] });
    if (action === 'get-session') return respond({ session, items });
    if (action === 'complete-session') {
      state.completions.push(request.postDataJSON());
      return respond({ sessionId: SESSION_ID, revision: 4, status: 'COMPLETED' });
    }
    return respond({ error: 'not_found' });
  });
  return state;
}

async function swipe(page, dx) {
  await page.evaluate(distance => {
    const card = document.querySelector('[data-class-card] .class-mode-action');
    const box = card.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
    const touch = (clientX) => new Touch({ identifier: 1, target: card, clientX, clientY: y });
    card.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(x)], changedTouches: [touch(x)] }));
    card.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [touch(x + distance)] }));
  }, dx);
}

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('7fit_case_admin_session', JSON.stringify({ token: 'class-mode-test-token', expiresAt: '2099-01-01T00:00:00.000Z' })));
  await page.setViewportSize({ width: 390, height: 844 });
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

test('class mode records sets action by action, keeps a draft, and completes the class', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  await expect(page.locator('[data-member-queue] .mh-queue-title')).toHaveText('上课模式测试课');
  await page.getByRole('button', { name: '开始上课' }).click();

  const mode = page.locator('[data-class-mode]');
  await expect(mode.locator('h3')).toHaveText('上课模式测试课');
  await expect(mode.locator('.class-mode-action')).toHaveText('弹力带水平拉开');
  await mode.getByRole('button', { name: '完成这个热身' }).click();
  // Marking the warm-up done moves on by itself.
  await expect(mode.locator('.class-mode-action')).toHaveText('哑铃卧推');
  // A right swipe goes back; the warm-up stays done, and tapping it again only undoes it.
  await swipe(page, 120);
  await expect(mode.locator('.class-mode-action')).toHaveText('弹力带水平拉开');
  await expect(mode.locator('[data-class-prep-done]')).toHaveAttribute('aria-pressed', 'true');
  await mode.locator('[data-class-prep-done]').click();
  await page.waitForTimeout(500);
  await expect(mode.locator('.class-mode-action')).toHaveText('弹力带水平拉开');
  await expect(mode.locator('[data-class-prep-done]')).toHaveAttribute('aria-pressed', 'false');
  await mode.locator('[data-class-prep-done]').click();
  await expect(mode.locator('.class-mode-action')).toHaveText('哑铃卧推');
  // A left swipe goes forward, a short or vertical one does nothing.
  await swipe(page, -30);
  await expect(mode.locator('.class-mode-action')).toHaveText('哑铃卧推');
  await swipe(page, -120);
  await expect(mode.locator('.class-mode-action')).toHaveText('平板支撑');
  await mode.getByRole('button', { name: '上一个' }).click();
  await expect(mode.locator('.class-mode-action')).toHaveText('哑铃卧推');
  await expect(mode.locator('.class-mode-last')).toContainText('3 组 × 16 kg × 10 次');
  await expect(mode.locator('.class-mode-limits')).toContainText('肩前侧不适');
  await expect(mode.locator('[data-class-input="load"]')).toHaveCount(2);
  // Weight comes before reps on every set row.
  expect(await mode.locator('.class-mode-set:not(.class-mode-set-labels)').first().evaluate(row => [...row.querySelectorAll('[data-class-input]')].map(input => input.dataset.classInput))).toEqual(['load', 'reps']);
  await expect(mode.locator('[data-class-input="load"]').first()).toHaveValue('16');
  await mode.getByRole('button', { name: '重量增加' }).first().click();
  await expect(mode.locator('[data-class-input="load"]').first()).toHaveValue('18');
  await mode.getByRole('button', { name: '第 1 组完成' }).click();
  await expect(mode.locator('[data-class-rest]')).toBeVisible();
  await expect(mode.locator('[data-class-rest-time]')).toHaveText(/^(1:00|0:5\d)$/);
  await mode.getByRole('button', { name: '跳过' }).click();
  await expect(mode.locator('[data-class-rest]')).toBeHidden();

  // Leaving and coming back restores the draft at the same action.
  await mode.getByRole('button', { name: '退出' }).click();
  await expect(mode).not.toBeVisible();
  await page.getByRole('button', { name: '开始上课' }).click();
  await expect(mode.locator('.class-mode-action')).toHaveText('哑铃卧推');
  await expect(mode.locator('.class-mode-set').filter({ has: page.locator('[data-class-done="0"]') })).toHaveClass(/done/);
  await expect(mode.locator('[data-class-input="load"]').first()).toHaveValue('18');

  await mode.getByRole('button', { name: '下一个' }).click();
  await expect(mode.locator('.class-mode-action')).toHaveText('平板支撑');
  await expect(mode.locator('[data-class-input="load"]')).toHaveCount(0);
  await mode.getByRole('button', { name: '完成本节课' }).click();

  await expect(mode.locator('.class-mode-action')).toHaveText('本节小结');
  await expect(mode.locator('.class-mode-summary')).toContainText('1 组 × 18 kg × 10 次');
  await mode.getByRole('button', { name: '确认完成本节课' }).click();
  await expect(mode).not.toBeVisible();

  expect(state.completions).toHaveLength(1);
  const body = state.completions[0];
  expect(body.sessionId).toBe(SESSION_ID);
  expect(body.expectedRevision).toBe(3);
  expect(body.items).toEqual([
    { id: PREP_ID, completed: true },
    { id: MAIN_ID, completed: true, sets: 1, reps: '10', loadKg: 18 },
    { id: CORE_ID, completed: false },
  ]);
  expect(await page.evaluate(id => localStorage.getItem('7fit_class_draft_v1_' + id), SESSION_ID)).toBeNull();
});

test('weight steps follow the equipment', async ({ page }) => {
  await page.goto('/#/coach');
  const steps = await page.evaluate(() => ['杠铃杆 + 杠铃片 + 深蹲架', '哑铃 + 哑铃架', '壶铃', '药球', '高位下拉一体机', '小飞鸟 / 小龙门架', '自重 / 垫子', '弹力带']
    .map(value => window.V14MemberClassMode.weightStep(value)));
  expect(steps).toEqual([2.5, 2, 4, 1, 5, 5, 0, 0]);
});

test('strength work on a bench or bodyweight still gets a weight row, cardio machines and bands do not', async ({ page }) => {
  await page.goto('/#/coach');
  const steps = await page.evaluate(() => {
    const step = (phase, id, equipment) => window.V14MemberClassMode.loadStep({ phase }, { id, equipment });
    return [
      step('PRIMARY', 'baojiayali_fentundun', '平凳'),
      step('ACCESSORY', 'x', '自重 / 垫子'),
      step('CORE', 'x', '自重 / 垫子'),
      step('SUPPORT', 'x', '自重 / 垫子'),
      step('PRIMARY', 'x', '弹力带'),
      step('CORE', 'x', '跑步机'),
      step('CORE', 'x', '低位划船一体机'),
      window.V14MemberClassMode.loadStep({ phase: 'CORE' }, { id: 'x', name: '双杠支撑保持', equipment: '下卷腹 + 双杠一体机' }),
    ];
  });
  expect(steps).toEqual([2, 2, 0, 0, 0, 0, 5, 0]);
});
