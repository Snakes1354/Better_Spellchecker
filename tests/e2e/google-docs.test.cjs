const { chromium } = require('playwright'); const fs = require('fs');
const EXT = require('path').resolve(__dirname, '../../dist/better-spellchecker-extension');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1100, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  // Serve the stand-in at the real Docs address; nothing goes to the internet.
  await ctx.route('https://docs.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: fs.readFileSync(__dirname + '/fake-google-docs.html') }));
  if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const bars = () => page.$$eval('better-spellchecker >> .bar', bs => bs.map(b => b.className.replace('bar ', '')));
  const waitBars = async (n = 1) => page.waitForFunction((n) => document.querySelector('better-spellchecker')?.shadowRoot.querySelectorAll('.bar').length >= n, n, { timeout: 20000 });
  const barCenter = (i) => page.$$eval('better-spellchecker >> .bar', (bs, i) => { const r = bs[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y - 8, w: r.width }; }, i);

  // ---------- Option A ----------
  await page.goto('https://docs.google.com/document/d/test/edit?mode=a');
  await waitBars(5); await sleep(300);
  console.log('A bars:', (await bars()).join(','));
  await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'bs-a.png') });
  // Underline width vs the actual word width
  const first = await barCenter(0);
  console.log('A first bar width', first.w.toFixed(1));
  await page.mouse.click(first.x, first.y);
  await page.waitForSelector('better-spellchecker >> .card.open');
  console.log('A card:', (await page.innerText('better-spellchecker >> .card')).replace(/\n+/g, ' / '));
  await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'bs-a-card.png') });
  await page.click('better-spellchecker >> .card .fixes button.primary'); await sleep(500);
  console.log('A text after fix:', JSON.stringify((await page.evaluate(() => __fakeDocs.text)).slice(0, 40)));

  // Autocorrect while typing at the end
  await page.mouse.click(300, 200); await sleep(200);
  await page.evaluate(() => __fakeDocs.caretToEnd());
  await page.keyboard.type(' Teh dog sat. I recieve mail ', { delay: 60 }); await sleep(800);
  console.log('A text end after typing:', JSON.stringify((await page.evaluate(() => __fakeDocs.text)).slice(-45)), 'len', await page.evaluate(() => __fakeDocs.text.length), 'caret', await page.evaluate(() => JSON.stringify(__fakeDocs.sel)));

  // Scroll: bars should move with the text
  const before = (await barCenter(0)).y;
  await page.evaluate(() => document.querySelector('.kix-appview-editor').scrollBy(0, 50)); await sleep(300);
  console.log('A bar moved on scroll by', (before - (await barCenter(0)).y).toFixed(1), 'px (expect 50)');

  // ---------- Option B fallback: text layer but no edit interface ----------
  await page.goto('https://docs.google.com/document/d/test/edit?mode=b');
  await waitBars(5); await sleep(300);
  const b0 = await barCenter(0); await page.mouse.click(b0.x, b0.y);
  await page.waitForSelector('better-spellchecker >> .card.open');
  console.log('B card:', (await page.innerText('better-spellchecker >> .card')).replace(/\n+/g, ' / '));
  console.log('B fix buttons disabled:', await page.$$eval('better-spellchecker >> .card .fixes button', bs => bs.every(b => b.disabled)));
  await page.keyboard.press('Escape');
  await page.waitForSelector('better-spellchecker >> .notice.open', { timeout: 15000 });
  console.log('B notice:', (await page.innerText('better-spellchecker >> .notice')).replace(/\n+/g, ' / '));

  // ---------- Nothing readable ----------
  await page.goto('https://docs.google.com/document/d/test/edit?mode=none');
  await page.waitForSelector('better-spellchecker >> .notice.open', { timeout: 15000 });
  console.log('none notice:', (await page.innerText('better-spellchecker >> .notice')).replace(/\n+/g, ' / '));
  await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'bs-none.png') });
  console.log('errors:', errors);
  await ctx.close();
})().catch(e => { console.error(e); process.exit(1); });
