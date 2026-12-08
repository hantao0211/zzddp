// Invented completion and ledger records only; never awards on the production family.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium, webkit } = await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base = process.env.SMOKE_BASE_URL, output = process.env.SMOKE_OUTPUT_DIR;
assert.ok(base?.endsWith(':13465')); await mkdir(output, { recursive: true });
const viewer = { id: '11111111-1111-4111-8111-111111111111', username: 'qa-child', name: '模拟孩子', role: 'child' };
const engine=process.env.SMOKE_BROWSER==='webkit'?webkit:chromium; const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
let earned = false, writes = 0; let timedState='open'; const errors = [];
try {
 const page = await browser.newPage({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true }); page.on('pageerror', e => errors.push(e.message));
 await page.route('**/assistant-api/**', async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname;
  const send = v => route.fulfill({ contentType: 'application/json', body: JSON.stringify(v) });
  if (req.method() !== 'GET') { writes++; throw Error('Reward UI must never write points'); }
  if (path.endsWith('/status')) return send({ authenticated: true, available: true, accounts: true, viewer, speech: true });
  if (path.endsWith('/memories')) return send({ items: [] });
  if (path.endsWith('/learning/practice/exams')) return send({items:[],deletedCount:0});
  if (path.endsWith('/homework-context')) return send({ date: '2026-11-20', revision: 1, entries: [], availableDates: [], familyNotes: [], hasMaterials: true });
  if (path.endsWith('/reading/state')) return send({ today: '2026-11-20', viewer, books: [], logs: [], rules: { dailyPoints: 2, backfillCounts: false, milestones: [] }, stats: { days: 0, minutes: 0, pages: 0, currentStreak: 0, bestStreak: 0, booksFinished: 0 }, growth: { balance: earned ? 1 : 0, earned: earned ? 1 : 0, ledger: earned ? [{ id: 'synthetic-credit', date: '2026-11-20', points: 1, label: '当天作业完成', kind: 'homework' }] : [] }, wishes: [], rewards: [], redemptions: [], calendar: [], reviewBudget: { used: 0, limit: 20 }, hasMore: false });
  if (path.endsWith('/learning/state')) { const date = url.searchParams.get('date'); return send({ date, status: 'processed', pending: false, note: '', dates: [date], quota: { calls: 0, limit: 60 }, homeworkReward: { eligible:true,earned,points:1,timed:{name:'模拟限时完成',state:timedState,points:timedState==='expired'?0:4,deadline:'2026-11-21T21:00:00+08:00',tiers:[{deadline:'2026-11-20T21:00:00+08:00',points:4},{deadline:'2026-11-21T21:00:00+08:00',points:2}]}}, uploads: ['memo', 'homework'].map(kind => ({ id: kind, date, kind, status: 'processed', files: [{ stored: true, pages: [], name: 'synthetic.jpg' }], subjects: [], issues: [] })), report: { date, memoId: 'memo', tasks: [{ id: 'task', subject: '数学', title: '数学P74', requirement: '模拟数学练习', format: 'written', coverage: 'complete', evidence: [], memoEvidence: [], missing: [], writtenCompletion: { version: 'written-v2', status: 'done', reason: '模拟做完', parts: [] } }], unclassified: [], unassigned: [], uncertainties: [], familyNotes: [], updatedAt: '' } }); }
  throw Error('Unexpected QA path: ' + path);
 });
 await page.goto(base + '/?studyDate=2026-11-20', { waitUntil: 'networkidle' });

 const status=page.getByRole('status').filter({has:page.getByText('模拟限时完成',{exact:true})});
 await status.getByText(/前完成并上传/).waitFor();
 for(const width of [320,390,768]){await page.setViewportSize({width,height:844});await status.scrollIntoViewIfNeeded();assert.ok(await status.evaluate(el=>el.scrollWidth<=el.clientWidth+1));await status.screenshot({path:output+'/deadline-'+width+'.png'});}
 await status.getByText('查看时间与奖励',{exact:true}).click();assert.match(await status.innerText(),/同一批作业只领一档/);
 for(const [state,expected]of [['waiting','已按时提交'],['earned','限时完成加奖已到账'],['expired','限时加奖已结束'],['unknown','还缺可核对的完成上传时间']]){timedState=state;await page.reload();await status.getByText(new RegExp(expected)).waitFor();}
 assert.equal(writes,0);assert.deepEqual(errors,[]);console.log('HOMEWORK_TIMED_CHILD_STATUS_ALL_STATES_OK',process.env.SMOKE_BROWSER);
} finally { await browser.close(); }
