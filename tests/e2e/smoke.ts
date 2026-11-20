import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Playwright is an optional tool, not a project dependency:
//   npm i --no-save playwright && npx playwright install chromium
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any;
const { chromium } = createRequire(import.meta.url)('playwright') as { chromium: { launch: () => Promise<any> } };

/**
 * Browser smoke test: drives the built app through the reference → storyboard →
 * draft journey in Demo mode and saves screenshots. Run `npm run build` first.
 *   npm run test:e2e
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shots = path.join(root, 'tests/e2e/screenshots');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'va-e2e-'));
const port = 4400 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
fs.mkdirSync(shots, { recursive: true });

function makeVideo(name: string, seconds: number, size = '640x360') {
  const file = path.join(dataDir, name);
  const out = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-t', String(seconds), '-i', `testsrc2=s=${size}:r=24`, '-f', 'lavfi', '-t', String(seconds), '-i', 'sine=f=440:r=44100', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file]);
  if (out.status !== 0) throw new Error('ffmpeg is required for the smoke test');
  return file;
}

// A scripted stand-in for yt-dlp, so Discover and bulk download run without network access.
const fakeYtdlp = path.join(dataDir, 'fake-yt-dlp.mjs');
const fixtureVideo = path.join(dataDir, 'fixture-download.mp4');
fs.writeFileSync(
  fakeYtdlp,
  `#!${process.execPath}
const args = process.argv.slice(2);
const url = args[args.length - 1];
const line = (o) => console.log(JSON.stringify(o));
if (url.includes('youtube.com/hashtag/') || url.includes('youtube.com/@')) {
  for (let i = 1; i <= 3; i++) line({ id: 'p' + i, url: url.endsWith('/videos') ? 'https://www.youtube.com/watch?v=p' + i : 'https://www.youtube.com/shorts/p' + i, title: 'Popular cat clip ' + i, duration: url.endsWith('/videos') ? 400 : null, view_count: 3000000 * i });
} else if (url.includes('youtube.com/results')) {
  if (url.includes('EgIQCQ')) { for (let i = 1; i <= 6; i++) line({ id: 's' + i, url: 'https://www.youtube.com/shorts/s' + i, title: 'Cat short number ' + i, channel: 'Pet Shorts ' + i, duration: 15 + i * 5, view_count: 900000 * i }); }
  else { for (let i = 1; i <= 5; i++) line({ id: 'l' + i, url: 'https://www.youtube.com/watch?v=l' + i, title: 'How to film your cat, part ' + i, channel: 'Cat Vlogs', duration: 300 + i * 60, view_count: 120000 * i, description: 'filming tips' }); }
} else if (args.includes('--flat-playlist') && url.includes('tiktok.com/@')) {
  for (let i = 1; i <= 3; i++) line({ id: 't' + i, url: 'https://www.tiktok.com/@democreator/video/' + i, title: 'Cat reacts ' + i, channel: 'Demo Creator', duration: 12, view_count: 2000000 / i, like_count: 300000 / i, comment_count: 4000, repost_count: 9000, upload_date: '20261101' });
} else if (url.includes('instagram.com/')) {
  console.error('ERROR: [instagram:user] demogram: Unable to extract data'); process.exit(1);
} else if (args.includes('--flat-playlist')) {
  // any other listing: nothing found
} else if (args.includes('--dump-single-json')) {
  line({ title: 'Downloaded ' + url.split('/').pop(), uploader: 'Some Creator', upload_date: '20260102', view_count: 1234 });
} else {
  const out = args[args.indexOf('-o') + 1].replace('%(ext)s', 'mp4');
  (await import('node:fs')).copyFileSync(${JSON.stringify(fixtureVideo)}, out);
}
`,
  { mode: 0o755 },
);

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'server/index.ts'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), VA_DATA_DIR: dataDir, VA_PROVIDER: 'mock', VA_AUDIO_CHUNK_S: '8', YTDLP_PATH: fakeYtdlp },
  stdio: 'inherit',
});

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/api/system/status`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not start');
}

const step = (label: string) => console.log(`  • ${label}`);
let n = 0;
const snap = async (page: Page, name: string) => page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`) });

let current: Page = null;
const errors: string[] = [];

async function main() {
  await waitForServer();
  fs.copyFileSync(makeVideo('fixture-src.mp4', 6), fixtureVideo);
  const reference = makeVideo('hero-reference.mp4', 20);
  const clipA = makeVideo('S01 opening close-up.mp4', 6);
  const clipB = makeVideo('S03 hands demo.mp4', 6);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.E2E_SCALE ?? 1) });
  current = page;
  page.on('pageerror', (e: Error) => errors.push(e.message));
  page.on('console', (m: { type: () => string; text: () => string }) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

  step('create a project');
  await page.goto(base);
  await page.getByRole('button', { name: 'New project' }).first().click();
  await page.getByPlaceholder('e.g. Spring bottle launch').fill('Spring bottle launch');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.waitForURL(/\/brief$/);

  step('intake: complete brief gives a draft without questions');
  await page.getByRole('textbox', { name: 'Message' }).fill('Brand: Northwind\nProduct: Insulated steel bottle\nObjective: drive trial of the refill programme\nPlatform: TikTok\nAudience for this video: commuting students\nCall to action: order a starter kit');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('To review').waitFor();
  await snap(page, 'brief-proposals');
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Adopt' }).first().click();
  await page.getByText('Entered by you').or(page.getByText('Your message').first()).first().waitFor();
  await snap(page, 'brief-adopted');

  step('discover: real-looking results, short- and long-form, download one');
  await page.getByRole('navigation').getByRole('link', { name: 'Discover', exact: true }).click();
  await page.getByPlaceholder(/funny cat videos/).fill('cat video');
  await page.getByRole('button', { name: 'Find references' }).click();
  await page.locator('.result').first().waitFor({ timeout: 30_000 });
  await snap(page, 'discover-short');
  await page.getByRole('tab', { name: /Long-form/ }).click();
  await page.locator('.result').first().waitFor();
  await snap(page, 'discover-long');
  await page.getByRole('tab', { name: /Short-form/ }).click();
  await page.locator('.result').first().getByRole('button', { name: 'Download' }).click();
  await page.locator('.result').first().getByRole('button', { name: 'In library' }).waitFor({ timeout: 30_000 });

  step('bulk download: paste several links');
  await page.getByRole('button', { name: 'Paste links' }).first().click();
  await page.getByRole('dialog').locator('textarea').fill('https://www.tiktok.com/@a/video/1\nhttps://www.instagram.com/reel/abc/\nhttps://www.tiktok.com/@a/video/1?is_from_webapp=1');
  await page.getByText('2 links found').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: /Download 2 videos/ }).click();
  await page.getByRole('dialog').getByText('In library').first().waitFor({ timeout: 30_000 });
  await snap(page, 'bulk-download');
  await page.keyboard.press('Escape');

  step('library: upload a reference and select it for analysis');
  await page.getByRole('navigation').getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('heading', { name: 'Library' }).waitFor();
  await page.locator('input[type=file]').first().setInputFiles(reference);
  await page.getByRole('button', { name: /Select hero-reference.mp4 for analysis/ }).waitFor();
  await page.getByRole('button', { name: /Select hero-reference.mp4 for analysis/ }).click();
  await snap(page, 'library');

  step('review: recognise, timeline, correct a line');
  await page.getByRole('button', { name: 'Open in Review' }).click();
  await page.getByRole('button', { name: 'Recognise' }).click();
  await page.getByText('Speech: complete').waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Correct this text' }).first().click();
  await page.getByLabel('Corrected text').fill('Here is the result — before anything else.');
  await page.getByRole('button', { name: 'Save correction' }).click();
  await page.getByText('Corrected').first().waitFor();
  await page.getByRole('button', { name: 'Next moment' }).click();
  await snap(page, 'review-timeline');

  step('review: analyse this one video');
  await page.getByRole('tab', { name: /Video analysis/ }).click();
  await page.getByRole('button', { name: 'Analyse this video' }).click();
  await page.getByText('Techniques', { exact: true }).waitFor({ timeout: 30_000 });
  await snap(page, 'review-video-analysis');

  step('review: file browser');
  await page.getByRole('navigation').getByRole('link', { name: 'Review', exact: true }).click();
  await page.getByRole('region', { name: 'Reference list' }).waitFor();
  await snap(page, 'review-browser');

  step('insights: build a blueprint and follow a citation back to the source');
  await page.getByRole('navigation').getByRole('link', { name: 'Insights', exact: true }).click();
  await page.getByRole('button', { name: 'Build blueprint' }).click();
  await page.getByRole('button', { name: /Use this blueprint/ }).waitFor({ timeout: 30_000 });
  await snap(page, 'insights-blueprint');
  await page.locator('.cite').first().click();
  await page.waitForURL(/review\/res_.*t=/);
  await page.locator('.ev.cited').waitFor();
  await snap(page, 'review-from-citation');

  step('plan: use the blueprint → directions → approve → storyboard → save → export');
  await page.getByRole('navigation').getByRole('link', { name: 'Insights', exact: true }).click();
  await page.getByRole('button', { name: /Use this blueprint/ }).click();
  await page.getByPlaceholder('Working title').fill('Refill in one step');
  await page.getByRole('button', { name: /Open in Plan/ }).click();
  await page.getByText('Planned from a blueprint:').waitFor();
  await page.getByRole('button', { name: 'Develop two directions' }).click();
  await page.getByRole('button', { name: 'Approve this version' }).first().waitFor({ timeout: 30_000 });
  await snap(page, 'plan-directions');
  await page.getByRole('button', { name: 'Approve this version' }).first().click();
  await page.getByRole('button', { name: 'Generate storyboard' }).click();
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await page.getByRole('region', { name: 'Storyboard Sheet' }).waitFor({ timeout: 30_000 });
  await page.getByLabel('S02 Dialogue / VO').fill('一步就够了 — one step is all it takes.');
  await page.getByText('Working copy saved').waitFor();
  await page.getByRole('button', { name: 'Save version' }).click();
  await page.getByLabel('Label (optional)').fill('For the shoot');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Save version' }).click();
  await page.getByText('Matches version 1').waitFor();
  await snap(page, 'plan-storyboard');
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  const csvText = fs.readFileSync(await csv.path(), 'utf8');
  if (!csvText.includes('一步就够了') || !csvText.includes('Dialogue / VO')) throw new Error('CSV does not match the saved storyboard');

  step('produce: assemble from own footage, revise pacing');
  await page.getByRole('navigation').getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('heading', { name: 'Library' }).waitFor();
  await page.getByRole('button', { name: 'Production Assets', exact: false }).first().click();
  await page.locator('input[type=file]').first().setInputFiles([clipA, clipB]);
  await page.getByRole('button', { name: /Actions for S03 hands demo/ }).first().waitFor();
  await page.getByRole('navigation').getByRole('link', { name: 'Produce', exact: true }).click();
  await page.getByRole('button', { name: /Assemble draft/ }).click();
  await page.getByText('Draft v1').waitFor();
  await page.locator('.draft video').first().waitFor({ timeout: 60_000 });
  await page.getByLabel('Revision for draft v1').fill('faster pacing');
  await page.getByRole('button', { name: 'Revise' }).click();
  await page.getByText('Draft v2').waitFor();
  await page.locator('.draft video').nth(1).waitFor({ timeout: 60_000 });
  await snap(page, 'produce');

  step('trash: delete → restore');
  await page.getByRole('navigation').getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('heading', { name: 'Library' }).waitFor();
  await page.getByRole('button', { name: 'All files' }).click();
  await page.getByRole('button', { name: 'Actions for hero-reference.mp4' }).click();
  await page.getByRole('menuitem', { name: 'Move to Trash…' }).click();
  await snap(page, 'delete-confirm');
  await page.getByRole('dialog').getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('navigation').getByRole('link', { name: 'Trash', exact: true }).click();
  await page.getByRole('button', { name: 'Restore' }).click();
  await page.getByText('Trash is empty').waitFor();
  await snap(page, 'trash');

  step('narrow window still works');
  await page.setViewportSize({ width: 820, height: 900 });
  await page.getByRole('navigation').getByRole('link', { name: 'Plan', exact: true }).click();
  await page.getByRole('region', { name: 'Storyboard Sheet' }).waitFor();
  await snap(page, 'plan-narrow');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base);
  await page.getByText('Spring bottle launch').waitFor();
  await snap(page, 'home');

  await browser.close();
  if (errors.length) throw new Error(`Browser errors:\n${errors.join('\n')}`);
}

main()
  .then(() => console.log(`\nSmoke test passed. Screenshots: ${path.relative(root, shots)}`))
  .catch(async (err) => {
    console.error(`\nSmoke test FAILED: ${err.message}`);
    if (errors.length) console.error(`Browser errors:\n${errors.slice(0, 5).join('\n')}`);
    await current?.screenshot({ path: path.join(shots, 'failure.png') }).catch(() => undefined);
    process.exitCode = 1;
  })
  .finally(() => {
    server.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    // Leave no browser or server behind, pass or fail.
    process.exit(process.exitCode ?? 0);
  });
