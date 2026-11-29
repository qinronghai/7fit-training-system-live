const { test, expect } = require('@playwright/test');

test('the default directory uses the real API only after authorizing this browser', async ({ page }) => {
  const code = 'menroll_' + 'x'.repeat(43);
  const expiresAt = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
  const requests = [];
  let deviceToken = null;
  await page.route('**/functions/v1/member-api**', async route => {
    const request = route.request();
    const action = new URL(request.url()).searchParams.get('action');
    requests.push(action);
    if (action === 'redeem-device') {
      const body = request.postDataJSON();
      expect(body.code).toBe(code);
      expect(body.token).toMatch(/^mdev_[A-Za-z0-9_-]{43}$/);
      expect(request.headers().authorization).toBeUndefined();
      if (deviceToken) expect(body.token).toBe(deviceToken);
      deviceToken = body.token;
      if (requests.length === 1) return route.abort();
      return route.fulfill({ json: { expiresAt } });
    }
    expect(request.headers().authorization).toBe(`Bearer ${deviceToken}`);
    return route.fulfill({ json: {
      counts: { ACTIVE: 2, ARCHIVED: 0, INACTIVE: 0 },
      members: [{ id: 'e1000000-0000-4000-8000-000000000001', displayName: '正式库验收样例', status: 'ACTIVE' }],
    } });
  });

  await page.goto('/#/coach/members');
  await expect(page.locator('[data-member-auth-recovery]')).toContainText('设备授权链接');
  await expect(page.getByText('示例数据', { exact: true })).toHaveCount(0);
  expect(requests).toEqual([]);

  await page.goto(`/?activate-device=1#/coach/members?device-access=${code}`);
  await expect(page.locator('[data-member-error]')).toContainText('会员列表暂时无法读取');
  await expect(page).toHaveURL(/\/#\/coach\/members$/);
  await page.reload();
  await expect(page.locator('[data-member-count="TOTAL"]')).toHaveText('2');
  await expect(page.getByRole('link', { name: '正式库验收样例' })).toBeVisible();
  await expect(page.locator('[data-member-auth-recovery]')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('link', { name: '正式库验收样例' })).toBeVisible();
  // The directory also reads member activity alongside each list load.
  expect(requests.filter(action => action !== 'list-member-activity')).toEqual(['redeem-device', 'redeem-device', 'list-members', 'list-members']);
  expect(await page.evaluate(() => sessionStorage.getItem('7fit_member_pending_device'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('7fit_case_admin_session'))).toBeNull();
});

test('a home-screen install is authorized by pasting a code copied from an authorized browser', async ({ browser }) => {
  const token = 'mdev_' + 'y'.repeat(43);
  const expires = Date.now() + 20 * 86400 * 1000;
  const routeApi = page => page.route('**/functions/v1/member-api**', route => {
    const auth = route.request().headers().authorization;
    if (auth !== `Bearer ${token}`) return route.fulfill({ status: 401, json: { error: 'unauthorized' } });
    return route.fulfill({ json: {
      counts: { ACTIVE: 1, ARCHIVED: 0, INACTIVE: 0 },
      members: [{ id: 'e1000000-0000-4000-8000-000000000001', displayName: '正式库验收样例', status: 'ACTIVE' }],
    } });
  });

  const authorized = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await authorized.addInitScript(([value, at]) => localStorage.setItem('7fit_member_device_session', JSON.stringify({ token: value, expiresAt: new Date(at).toISOString() })), [token, expires]);
  const source = await authorized.newPage();
  await routeApi(source);
  await source.goto('/#/coach/members');
  await source.getByRole('button', { name: '复制本机授权码' }).click();
  await expect(source.locator('[data-member-device-share-status]')).toContainText('已复制');
  const copied = await source.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(`${token}.${expires}`);
  await authorized.close();

  const install = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await install.newPage();
  await routeApi(page);
  await page.goto('/#/coach/members');
  await expect(page.locator('[data-member-auth-recovery]')).toContainText('设备授权链接');
  await expect(page.locator('.member-directory-total')).toHaveCSS('visibility', 'hidden');
  await page.getByLabel('粘贴授权链接或授权码').fill('mdev_short');
  await page.getByRole('button', { name: '授权此设备' }).click();
  await expect(page.locator('[data-member-device-auth-error]')).toContainText('没有识别到授权码');
  await page.getByLabel('粘贴授权链接或授权码').fill(` ${copied}\n`);
  await page.getByRole('button', { name: '授权此设备' }).click();
  await expect(page.getByRole('link', { name: '正式库验收样例' })).toBeVisible();
  await expect(page.locator('[data-member-count="TOTAL"]')).toHaveText('1');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('7fit_member_device_session')));
  expect(stored).toEqual({ token, expiresAt: new Date(expires).toISOString() });
  await install.close();
});

test('pasting a fresh enrollment link redeems it in place', async ({ page }) => {
  const code = 'menroll_' + 'z'.repeat(43);
  let deviceToken = null;
  await page.route('**/functions/v1/member-api**', route => {
    const request = route.request();
    if (new URL(request.url()).searchParams.get('action') === 'redeem-device') {
      expect(request.postDataJSON().code).toBe(code);
      deviceToken = request.postDataJSON().token;
      return route.fulfill({ json: { expiresAt: new Date(Date.now() + 30 * 86400 * 1000).toISOString() } });
    }
    if (request.headers().authorization !== `Bearer ${deviceToken}`) return route.fulfill({ status: 401, json: { error: 'unauthorized' } });
    return route.fulfill({ json: { counts: { ACTIVE: 0, ARCHIVED: 0, INACTIVE: 0 }, members: [] } });
  });
  await page.goto('/#/coach/members');
  await page.getByLabel('粘贴授权链接或授权码').fill(`https://example.test/?activate-device=1#/coach/members?device-access=${code}`);
  await page.getByRole('button', { name: '授权此设备' }).click();
  await expect(page.getByText('还没有会员记录')).toBeVisible();
  expect(deviceToken).toMatch(/^mdev_[A-Za-z0-9_-]{43}$/);
});
