const { test, expect } = require('@playwright/test');

const API = 'https://ynsodlyanpmixbbxblqh.supabase.co/functions/v1/member-api';
const MEMBER_ID = 'c5000000-0000-4000-8000-000000000001';

async function mockApi(page) {
  const state = { saved: [], deleted: [], measurements: [
    { schemaVersion: 1, id: 'c6000000-0000-4000-8000-000000000002', memberId: MEMBER_ID, measuredOn: '2026-11-20', weightKg: 58.2, bodyFatPct: 26.4, waistCm: 72, createdAt: '2026-11-20T10:00:00Z' },
    { schemaVersion: 1, id: 'c6000000-0000-4000-8000-000000000001', memberId: MEMBER_ID, measuredOn: '2026-10-08', weightKg: 59.8, bodyFatPct: 28.5, waistCm: 75, createdAt: '2026-10-08T10:00:00Z' },
  ] };
  const member = {
    schemaVersion: 1, id: MEMBER_ID, displayName: '主页测试会员', status: 'ACTIVE', trainingLevel: 'L3', primaryGoal: '减脂塑形、臀腿塑形', archivedAt: null,
    trainingProfile: { schemaVersion: 1, experienceLevel: null, movementConstraints: ['左膝深屈时不适'], preferredEquipment: [], notes: null },
    profileDetails: { schemaVersion: 1, sex: 'F', age: 32, heightCm: 163, weightKg: 58.2, goals: ['减脂塑形', '臀腿塑形'], healthFlags: ['腰椎问题'], weeklySessions: 2 },
    coachNotes: null, createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z',
  };
  await page.route(`${API}**`, async route => {
    const request = route.request();
    const action = new URL(request.url()).searchParams.get('action');
    const respond = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    if (action === 'get-member') return respond({ member });
    if (action === 'list-sessions') return respond({ sessions: [] });
    if (action === 'get-member-training-context') return respond({ context: {
      schemaVersion: 1, memberId: MEMBER_ID, displayName: member.displayName, trainingLevel: 'L3', lastCompletedSession: null,
      recentSessions: [], recentPatterns: [], recentActions: [], recentPrimaryMuscles: [], actionHistory: [],
      actionProgress: [{ actionId: 'squat', actionNameSnapshot: '高脚杯深蹲', points: [{ sessionDate: '2026-11-13', loadKg: 12 }, { sessionDate: '2026-11-20', loadKg: 14 }, { sessionDate: '2026-11-27', loadKg: 16 }] }],
      stats: { last4WeeksSessions: 8, thisMonthSessions: 6, totalCompletedSessions: 24, setsByBucket: { lower: 36, upper: 28, support: 10, core: 12 } },
    } });
    if (action === 'list-body-measurements') return respond({ measurements: state.measurements });
    if (action === 'save-body-measurement') {
      const body = request.postDataJSON();
      state.saved.push(body);
      const saved = { schemaVersion: 1, id: 'c6000000-0000-4000-8000-000000000003', createdAt: '2026-11-29T10:00:00Z', ...body };
      state.measurements = [saved, ...state.measurements];
      return respond({ measurement: saved });
    }
    if (action === 'delete-body-measurement') {
      state.deleted.push(request.postDataJSON().id);
      state.measurements = state.measurements.filter(row => row.id !== request.postDataJSON().id);
      return respond({ deleted: true });
    }
    return respond({ error: 'not_found' });
  });
  return state;
}

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', error => page.errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('7fit_case_admin_session', JSON.stringify({ token: 'home-test-token', expiresAt: '2099-01-01T00:00:00.000Z' })));
  await page.setViewportSize({ width: 390, height: 844 });
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
});

test('the member home shows facts, notes, progress, body tests and the four-week ring', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  const heading = page.locator('.member-detail-heading');
  await expect(heading.locator('.mh-tags')).toContainText('L3 负重进阶');
  await expect(heading.locator('.mh-tags')).toContainText('臀腿塑形');
  await expect(heading.locator('.mh-facts')).toHaveText('女 · 32 岁 · 163 cm · 58.2 kg · 每周 2 次');
  await expect(heading.locator('.mh-stats')).toContainText('6本月节数');
  await expect(heading.locator('.mh-stats')).toContainText('24累计节数');
  await expect(page.locator('[data-member-notes]')).toContainText('腰椎问题');
  await expect(page.locator('[data-member-notes]')).toContainText('左膝深屈时不适');
  await expect(page.locator('[data-member-progress]')).toContainText('12 → 16 kg');
  await expect(page.locator('[data-member-body] .mh-metric').first()).toContainText('58.2');
  await expect(page.locator('[data-member-body] .mh-metric').first()).toContainText('比 10.8 −1.6');
  await expect(page.locator('[data-member-weeks]')).toContainText('8 节');
  await expect(page.locator('[data-member-weeks] li[data-vb-bucket="lower"]')).toContainText('36 组');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();

  await page.locator('[data-member-body-add]').click();
  const dialog = page.locator('[data-member-body-dialog]');
  await expect(dialog.locator('input[name="weightKg"]')).toBeFocused();
  await expect(dialog.locator('input[name="weightKg"]')).toHaveAttribute('placeholder', '上次 58.2');
  await dialog.locator('[data-body-save]').click();
  await expect(dialog.locator('[data-body-error]')).toHaveText('至少填一项。');
  await dialog.locator('input[name="weightKg"]').fill('57.6');
  await dialog.locator('input[name="upperArmCm"]').fill('26.5');
  await dialog.locator('[data-body-save]').click();
  await expect(dialog.locator('.body-history li')).toHaveCount(3);
  expect(state.saved[0]).toMatchObject({ memberId: MEMBER_ID, weightKg: 57.6, upperArmCm: 26.5 });
  await expect(dialog.locator('.body-figure')).toContainText('57.6');
  await dialog.locator('[data-body-metric="waistCm"]').click();
  await expect(dialog.locator('.body-figure')).toContainText('72');

  page.once('dialog', confirm => confirm.accept());
  await dialog.locator('[data-body-delete="c6000000-0000-4000-8000-000000000001"]').click();
  await expect(dialog.locator('.body-history li')).toHaveCount(2);
  expect(state.deleted).toEqual(['c6000000-0000-4000-8000-000000000001']);
  await dialog.locator('[data-body-close]').click();
  await expect(page.locator('[data-member-body] [data-member-body-open]')).toHaveText('全部体测（2）');
});

test('the profile form opens with the saved details and keeps the goal summary in sync', async ({ page }) => {
  await mockApi(page);
  await page.goto(`/#/coach/members/${MEMBER_ID}`);
  await page.locator('[data-member-profile]').click();
  const form = page.locator('[data-member-form-dialog]');
  await expect(form.locator('[name="heightCm"]')).toHaveValue('163');
  await expect(form.locator('input[name="trainingLevel"][value="L3"]')).toBeChecked();
  await expect(form.locator('input[name="healthFlags"][value="腰椎问题"]')).toBeChecked();
  await expect(form.locator('[data-member-goals-summary]')).toHaveText('减脂塑形、臀腿塑形');
  await form.locator('[data-member-goals] summary').click();
  await form.locator('label:has(input[name="goals"][value="减脂塑形"])').click();
  await expect(form.locator('[data-member-goals-summary]')).toHaveText('臀腿塑形');
  await form.locator('[name="age"]').fill('300');
  await form.locator('[data-member-form-submit]').click();
  await expect(form.locator('[data-member-form-error]')).toHaveText('年龄请填 5–100。');
});
