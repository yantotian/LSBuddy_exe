import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:7700';
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200));
});
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));

const shot = async (name) => {
  await page.screenshot({ path: `_t_${name}.png` });
  console.log(`shot ${name}  url=${page.url()}`);
};

try {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot('01-landing');

  // Login if redirected to auth
  const userInput = page.locator('input[name="username"], input[autocomplete="username"]').first();
  if (await userInput.isVisible({ timeout: 5000 }).catch(() => false)) {
    await userInput.fill('testadmin');
    await page.locator('input[name="password"], input[type="password"]').first().fill('TestPass123');
    await shot('02-login-filled');
    await page.locator('button[type="submit"]').first().click();
    await page.waitForTimeout(3500);
    await shot('03-after-login');
  } else {
    console.log('no login form visible at', page.url());
  }

  await page.goto(BASE + '/subjects', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await shot('04-subjects-list');

  // Open Constitutional Law II
  const card = page.locator('text=Constitutional Law II').first();
  if (await card.isVisible({ timeout: 8000 }).catch(() => false)) {
    await card.click();
  } else {
    console.log('subject card not found');
  }
  await page.waitForTimeout(3000);
  await shot('05-subject-detail');

  // Bar Questions tab
  const tab = page.getByRole('tab', { name: /Bar Questions/ });
  if (await tab.isVisible({ timeout: 8000 }).catch(() => false)) {
    await tab.click();
    await page.waitForTimeout(1500);
    await shot('06-bar-questions-tab');
  } else {
    console.log('Bar Questions tab NOT FOUND');
    const tabs = await page.getByRole('tab').allInnerTexts().catch(() => []);
    console.log('tabs present:', JSON.stringify(tabs));
  }

  // Open the add dialog
  const addBtn = page.getByRole('button', { name: 'Add Question' }).first();
  if (await addBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
    await addBtn.click();
    await page.waitForTimeout(1200);
    await shot('07-add-dialog');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }

  // Subjects list count badge
  await page.goto(BASE + '/subjects', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  await shot('08-subjects-count');

  // Bar Questions page deep link
  await page.goto(BASE + '/bar-questions', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await shot('09-bar-questions-page');
} catch (e) {
  console.log('ERROR:', String(e).slice(0, 500));
  await shot('99-error');
} finally {
  await browser.close();
}
console.log('done');
