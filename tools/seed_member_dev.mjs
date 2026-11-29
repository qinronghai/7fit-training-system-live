// Fill the local member preview (tools/serve_member_dev.mjs) with realistic members for self-checks.
// Usage: start the `member-dev` preview, then `node tools/seed_member_dev.mjs [http://127.0.0.1:4174]`.
// Sessions are built with the composer's own resolver, then completed or queued through the member API.
import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://127.0.0.1:4174';

const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', error => console.error('page error:', error.message));
await page.goto(`${BASE}/index.html#/coach`);
await page.waitForFunction(() => window.V14MemberAPI && window.V14CoachModules?.ComposerView && window.V14MemberSnapshots);

const summary = await page.evaluate(async () => {
  const api = window.V14MemberAPI;
  const view = window.V14CoachModules.ComposerView;
  const today = window.V14MemberSnapshots.localDate();
  const shift = days => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
  const placeholder = index => { const d = new Date('2090-01-01T00:00:00Z'); d.setUTCDate(d.getUTCDate() + index); return d.toISOString().slice(0, 10); };
  const modeName = key => window.V14_DATA.composer.lowerModes[key]?.name || window.V14_DATA.composer.upperModes[key]?.name;
  const IDS = {
    lin: 'e1000000-0000-4000-8000-000000000001', chen: 'd2000000-0000-4000-8000-000000000001',
    zhou: 'd2000000-0000-4000-8000-000000000002', xu: 'd2000000-0000-4000-8000-000000000003', zhang: 'd2000000-0000-4000-8000-000000000004',
  };

  async function plan(memberId, { level, lower, upper, date, title }) {
    const ctx = view.composerContext({ query: { level, lower, upper, memberId } });
    const details = view.buildComposerSessionDetails(ctx);
    const session = title ? { ...ctx.resolvedSession, title, copyContext: { ...ctx.resolvedSession.copyContext, title } } : ctx.resolvedSession;
    const intent = await window.V14MemberSnapshots.prepareIntent(session, { memberId, sessionDate: date, sessionDetails: details });
    const result = await window.V14MemberSnapshots.send(intent);
    return result.sessionId;
  }

  // Completes a class; loads grow with `step` when `withLoad` is set.
  async function complete(sessionId, step, withLoad) {
    const { session, items } = await api.getSession(sessionId);
    const patches = items.map(item => {
      if (item.phase === 'PREP') return { id: item.id, completed: true };
      const base = { A: 12, B: 8, D1: 10, D2: 5 }[String(item.slotKey).split('__').pop()];
      const patch = { id: item.id, completed: true, sets: 3, reps: '12' };
      if (withLoad && base) patch.loadKg = base + step * 2;
      return patch;
    });
    await api.completeSession(sessionId, session.revision, withLoad ? patches : undefined);
  }

  const rotation = [['squat', 'horizontal_pull'], ['hinge', 'vertical_push'], ['hip_extension', 'vertical_pull'], ['single_leg_squat', 'horizontal_push'], ['single_leg_hinge', 'horizontal_pull'], ['squat', 'vertical_pull'], ['hip_extension', 'horizontal_push']];

  // 林同学: full profile, history with growing loads, a package half done, one dated class that was missed.
  await api.saveMember({ id: IDS.lin, trainingLevel: 'L3', primaryGoal: '减脂塑形、臀腿塑形', trainingProfile: { schemaVersion: 1, movementConstraints: ['左膝深屈时不适，深蹲到大腿水平'] },
    profileDetails: { schemaVersion: 1, sex: 'F', age: 32, heightCm: 163, weightKg: 58.2, goals: ['减脂塑形', '臀腿塑形'], healthFlags: ['腰椎问题'], weeklySessions: 2 } });
  const history = [-42, -35, -28, -21, -17];
  for (const [index, offset] of history.entries()) {
    const [lower, upper] = rotation[index];
    await complete(await plan(IDS.lin, { level: 'L3', lower, upper, date: shift(offset) }), index, true);
  }
  const pack = [['hip_extension', 'horizontal_pull'], ['squat', 'horizontal_push'], ['single_leg_hinge', 'vertical_pull'], ['hinge', 'vertical_push'], ['hip_extension', 'vertical_pull'], ['single_leg_squat', 'horizontal_pull'], ['hinge', 'horizontal_push'], ['squat', 'vertical_pull']];
  for (const [index, [lower, upper]] of pack.entries()) {
    const title = `第 ${index + 1}/8 节${index === 7 ? '（复测）' : ''}｜${modeName(lower)} + ${modeName(upper)}`;
    const done = index < 3;
    const id = await plan(IDS.lin, { level: 'L3', lower, upper, title, date: done ? shift([-12, -8, -4][index]) : placeholder(index) });
    if (done) await complete(id, 5 + index, true);
  }
  await plan(IDS.lin, { level: 'L3', lower: 'squat', upper: 'horizontal_pull', date: shift(-2) });
  await api.saveBodyMeasurement({ memberId: IDS.lin, measuredOn: shift(-40), weightKg: 60.1, bodyFatPct: 28.4, waistCm: 75, upperArmCm: 28 });
  await api.saveBodyMeasurement({ memberId: IDS.lin, measuredOn: shift(-20), weightKg: 59.0, bodyFatPct: 27.3, waistCm: 73 });
  await api.saveBodyMeasurement({ memberId: IDS.lin, measuredOn: shift(-3), weightKg: 58.2, bodyFatPct: 26.4, waistCm: 72, upperArmCm: 27 });

  // 陈同学: has not come for over five weeks.
  for (const [index, offset] of [-48, -38].entries()) await complete(await plan(IDS.chen, { level: 'L1', lower: rotation[index][0], upper: rotation[index][1], date: shift(offset) }), index, true);

  // 周同学: brand new, nothing recorded.
  await api.saveMember({ id: IDS.zhou, profileDetails: { schemaVersion: 1, sex: 'M', age: 41 } });

  // 许同学: trains often but never records loads; a class is booked for today.
  for (const [index, offset] of [-10, -6, -3].entries()) await complete(await plan(IDS.xu, { level: 'L2', lower: rotation[index + 2][0], upper: rotation[index + 2][1], date: shift(offset) }), index, false);
  await plan(IDS.xu, { level: 'L2', lower: 'hip_extension', upper: 'horizontal_pull', date: today });

  // 张同学: a full package queued, never trained.
  for (const [index, [lower, upper]] of pack.entries()) await plan(IDS.zhang, { level: 'L2', lower, upper, title: `第 ${index + 1}/8 节｜${modeName(lower)} + ${modeName(upper)}`, date: placeholder(index) });

  const counts = {};
  for (const [name, id] of Object.entries(IDS)) counts[name] = (await api.listSessions(id, { limit: 100 })).map(session => session.status[0]).join('');
  return counts;
});

console.log('seeded member preview:', summary);
await browser.close();
