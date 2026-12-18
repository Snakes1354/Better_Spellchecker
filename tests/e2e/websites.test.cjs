const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const EXT = require('path').resolve(__dirname, '../../dist/better-spellchecker-extension');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const server = http.createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end(fs.readFileSync(path.join(__dirname, 'websites.html'))); }).listen(8765);
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport: { width: 1100, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const extId = sw.url().split('/')[2];
  console.log('extension id', extId);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://localhost:8765/');
  const bars = () => page.$$eval('better-spellchecker >> .bar', bs => bs.map(b => b.className.replace('bar ', ''))).catch(() => []);
  const waitCheck = async () => { const before = await page.evaluate(() => document.querySelector('better-spellchecker')?.dataset.checked); await page.waitForFunction(b => { const v = document.querySelector('better-spellchecker')?.dataset.checked; return v && v !== b; }, before, { timeout: 20000 }); await sleep(100); };

  // 1. Textarea
  let t = Date.now();
  await page.click('#ta');
  await page.keyboard.type('We will organize the the meeting. Its a good idea.', { delay: 5 });
  await waitCheck();
  console.log('textarea bars:', await bars(), `(first check incl. engine start: ${Date.now() - t} ms)`);
  // time a second check
  t = Date.now(); await page.keyboard.type(' I realized it.'); await waitCheck(); console.log('textarea bars after more typing:', (await bars()).length, `(${Date.now() - t} ms incl. typing+200ms pause)`);
  await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'bs-textarea.png') });

  // click on "organize": find its rect via the bars (first spelling bar)
  const firstBar = await page.$eval('better-spellchecker >> .bar.spelling', b => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y - 6 }; });
  await page.mouse.click(firstBar.x, firstBar.y);
  await page.waitForSelector('better-spellchecker >> .card.open');
  console.log('card:', (await page.innerText('better-spellchecker >> .card')).replace(/\n+/g, ' / '));
  await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'bs-card.png') });
  await page.click('better-spellchecker >> .card .fixes button.primary');
  await sleep(100);
  console.log('textarea value:', JSON.stringify(await page.inputValue('#ta')));
  await page.keyboard.press('Control+z');
  console.log('after undo:', JSON.stringify(await page.inputValue('#ta')));

  // 2. Autocorrect in textarea
  await page.keyboard.press('End');
  await page.keyboard.type(' teh dog ', { delay: 20 }); await sleep(300);
  console.log('autocorrect textarea:', JSON.stringify((await page.inputValue('#ta')).slice(-12)));

  // 3. Input
  await page.click('#inp'); await page.keyboard.type('My favorite color is gray', { delay: 5 }); await waitCheck();
  console.log('input bars:', await bars());

  // 4. Contenteditable
  await page.click('#ce div:last-child');
  await page.keyboard.type('I recieve alot of emails and we analyzed them. Teh end ', { delay: 15 });
  await waitCheck();
  console.log('ce text:', JSON.stringify(await page.innerText('#ce')));
  console.log('ce bars:', await bars());
  await page.screenshot({ path: require('path').join(require('os').tmpdir(), 'bs-ce.png') });
  const ceBar = await page.$$eval('better-spellchecker >> .bar', bs => { const b = bs[bs.length - 1]; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y - 6 }; });
  await page.mouse.click(ceBar.x, ceBar.y);
  await page.waitForSelector('better-spellchecker >> .card.open');
  console.log('ce card:', (await page.innerText('better-spellchecker >> .card .message')));
  await page.click('better-spellchecker >> .card .fixes button.primary'); await sleep(150);
  console.log('ce after fix:', JSON.stringify(await page.innerText('#ce')));

  // 5. Add to dictionary
  await page.click('#ta'); await page.keyboard.press('Control+a'); await page.keyboard.type('Zorblax went home.'); await waitCheck();
  const zb = await page.$eval('better-spellchecker >> .bar.spelling', b => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y - 6 }; });
  await page.mouse.click(zb.x, zb.y); await page.waitForSelector('better-spellchecker >> .card.open');
  await page.click('better-spellchecker >> .card .add'); await waitCheck();
  console.log('after add-to-dictionary bars:', await bars(), 'stored words:', await sw.evaluate(() => chrome.storage.local.get('words')));

  // 6. Password and spellcheck=false fields are ignored
  await page.click('#pw'); await page.keyboard.type('teh recieve '); await sleep(600);
  console.log('password value (must be unchanged):', await page.inputValue('#pw'), 'bars:', (await bars()).length);
  await page.click('#code'); await page.keyboard.type('teh recieve '); await sleep(600);
  console.log('code value (must be unchanged):', await page.inputValue('#code'));

  // 7. Pause on this site
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, pausedSites: ['localhost'] } }); });
  await sleep(300); await page.click('#ta'); await page.keyboard.press('End'); await page.keyboard.type(' teh '); await sleep(600);
  console.log('paused: bars', (await bars()).length, 'value', JSON.stringify(await page.inputValue('#ta')));

  // 8. Popup renders
  const popup = await ctx.newPage(); await popup.goto(`chrome-extension://${extId}/popup.html`); await sleep(300);
  await popup.setViewportSize({ width: 300, height: 560 }); await popup.screenshot({ path: require('path').join(require('os').tmpdir(), 'bs-popup.png') });
  console.log('popup words:', await popup.innerText('#words'));
  console.log('page errors:', errors);
  await ctx.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
