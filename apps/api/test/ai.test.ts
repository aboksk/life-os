import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiProvider, CONFIG, start, type Harness, type Json } from './helpers.js';

let t: Harness;
let provider: Json;
let answers: Json[] = [];
let requests: Json[] = [];
beforeAll(async () => { t = await start(); provider = t.app.get(AiProvider, { strict: false }); });
afterAll(() => t.close());
beforeEach(() => {
  t.at('2026-12-07T10:00');
  answers = []; requests = [];
  provider.configured = () => true;
  provider.generate = async (r: Json) => { requests.push(r); return { data: answers.shift(), model: 'fake', inputTokens: 1, outputTokens: 1 }; };
});

const request = { ambition: 'Become a full-stack developer', level: 'basics', minutesPerDay: 60, daysPerWeek: 5, steps: 3, targetDate: '2027-06-07' };
const plan = (minutes = 45) => ({
  title: 'Full-stack developer', summary: 'Realistic pace.',
  milestones: [['JS', '2027-01-31'], ['React', '2027-03-31'], ['API', '2027-06-01']].map(([title, deadline]) => ({ title, description: '', deadline, tasks: [`Start ${title}`] })),
  habits: [{ title: 'Practice coding', minutes, sessionsPerWeek: 5, milestone: 0 }],
});

describe('планировщик', () => {
  it('без ключа честно сообщает об этом', async () => {
    provider.configured = () => false;
    const u = await t.user();
    expect((await u.get('/ai/status')).body.configured).toBe(false);
    expect((await u.post('/ai/plans', request)).body.error.code).toBe('ai_not_configured');
  });
  it('перегруженный план отклоняется, исправленный остаётся черновиком до одобрения', async () => {
    const u = await t.user();
    answers = [plan(90), plan(45)];
    const draft = (await u.post('/ai/plans', request)).body;
    expect(requests).toHaveLength(2);
    expect(requests[1].messages.at(-1).content).toContain('450 minutes per week but only 300');
    expect(draft).toMatchObject({ status: 'draft', load: { required: 225, available: 300, fits: true } });
    expect((await u.get('/habits')).body).toEqual([]);
    expect((await u.get('/goals')).body).toEqual([]);

    const [a, b] = await Promise.all([u.post(`/ai/plans/${draft.id}/approve`), u.post(`/ai/plans/${draft.id}/approve`)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const goals = (await u.get('/goals')).body;
    expect(goals).toHaveLength(1);
    expect(goals[0].milestones.map((m: Json) => [m.title, m.tasks.length, m.habits.length])).toEqual([['JS', 1, 1], ['React', 1, 0], ['API', 1, 0]]);
    expect((await u.get('/habits')).body[0]).toMatchObject({ title: 'Practice coding', schedule: { type: 'weekly_quota', quota: 5 } });
  });
  it('дважды нереалистичный план не показывается', async () => {
    const u = await t.user();
    answers = [plan(90), plan(120)];
    expect((await u.post('/ai/plans', request)).body.error.code).toBe('plan_not_realistic');
  });
  it('правка и отказ', async () => {
    const u = await t.user();
    answers = [plan()];
    const draft = (await u.post('/ai/plans', request)).body;
    expect((await u.put(`/ai/plans/${draft.id}`, plan(100))).body.load.overloaded).toBe(true);
    const thief = await t.user();
    expect((await thief.post(`/ai/plans/${draft.id}/approve`)).status).toBe(404);
    expect((await u.post(`/ai/plans/${draft.id}/reject`)).status).toBe(204);
    expect((await u.post(`/ai/plans/${draft.id}/approve`)).status).toBe(409);
  });
  it('корректировка меняет оставшиеся шаги и темп привычки, не трогая сделанное', async () => {
    const u = await t.user();
    answers = [plan()];
    const goal = (await u.post(`/ai/plans/${(await u.post('/ai/plans', request)).body.id}/approve`)).body;
    await u.patch(`/milestones/${goal.milestones[0].id}`, { completed: true });
    const next = plan(30);
    answers = [{ ...next, milestones: next.milestones.slice(1).map((m) => ({ ...m, title: `${m.title} 2` })), habits: [{ ...next.habits[0], sessionsPerWeek: 3 }] }];
    const review = (await u.post(`/ai/goals/${goal.id}/review`)).body;
    expect(review.goalId).toBe(goal.id);
    expect((await u.get(`/goals/${goal.id}`)).body.milestones[1].title).toBe('React');
    const after = (await u.post(`/ai/plans/${review.id}/approve`)).body;
    expect(after.milestones.map((m: Json) => [m.title, m.completed])).toEqual([['JS', true], ['React 2', false], ['API 2', false]]);
    const habits = (await u.get('/habits')).body;
    expect(habits).toHaveLength(1);
    expect(habits[0].targetMinutes).toBe(30);
    expect((habits[0].nextSchedule ?? habits[0].schedule).quota).toBe(3);
  });
});

describe('ассистент', () => {
  it('предложения проверяются, а не применяются', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Chess', schedule: { type: 'daily' } })).body;
    const none = { targetId: null, date: null, minutes: null, sessionsPerWeek: null, title: 'x' };
    answers = [{ reply: 'Move chess', proposals: [
      { ...none, type: 'skip_habit', targetId: h.id, title: 'Fake name' }, { ...none, type: 'move_task', targetId: '00000000-0000-0000-0000-000000000000', date: '2026-12-08' }, { ...none, type: 'create_task', title: 'Exam', date: '2020-01-01' },
    ] }];
    const res = (await u.post('/ai/chat', { message: 'Too much today' })).body;
    expect(res.proposals).toEqual([{ type: 'skip_habit', habitId: h.id, title: 'Chess', date: '2026-12-07' }, { type: 'create_task', title: 'Exam', dueDate: '2026-12-07', minutes: null }]);
    expect((await u.get('/today')).body.activities[0].state).toBe('pending');
    expect(JSON.stringify(requests)).not.toContain(u.email);
    answers = [{ reply: 'ok', proposals: [] }];
    await u.post('/ai/chat', { conversationId: res.conversationId, message: 'Thanks' });
    expect(requests[1].messages.map((m: Json) => m.role)).toEqual(['user', 'assistant', 'user']);
    const thief = await t.user();
    expect((await thief.get(`/ai/conversations/${res.conversationId}`)).status).toBe(404);
    expect((await thief.post('/ai/chat', { conversationId: res.conversationId, message: 'x' })).status).toBe(404);
  });
  it('выключатель и дневной лимит', async () => {
    const u = await t.user();
    await u.patch('/me/settings', { aiEnabled: false });
    expect((await u.post('/ai/chat', { message: 'hi' })).body.error.code).toBe('ai_disabled');
    await u.patch('/me/settings', { aiEnabled: true });
    (t.app.get(CONFIG) as Json).AI_DAILY_LIMIT = 2;
    answers = Array.from({ length: 4 }, () => ({ reply: 'ok', proposals: [] }));
    const codes = await Promise.all([1, 2, 3, 4].map(() => u.post('/ai/chat', { message: 'hi' }).then((r: Json) => r.status)));
    expect(codes.sort()).toEqual([200, 200, 429, 429]);
    (t.app.get(CONFIG) as Json).AI_DAILY_LIMIT = 40;
  });
  it('итог недели создаётся один раз', async () => {
    const u = await t.user();
    await u.post('/habits', { title: 'Read', schedule: { type: 'daily' } });
    t.at('2026-12-14T10:00');
    expect((await u.get('/ai/weekly-summary')).body.summary).toBeNull();
    answers = [{ summary: 'Quiet week.', adjustment: 'Try 10 minutes.' }];
    await u.post('/ai/weekly-summary');
    expect((await u.post('/ai/weekly-summary')).body.summary).toEqual({ from: '2026-12-07', content: 'Quiet week.\n\nTry 10 minutes.' });
    expect(requests).toHaveLength(1);
  });
});
