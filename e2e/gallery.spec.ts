import { expect, type Page, test } from '@playwright/test';
import { type Files, createGallery } from '../server/gallery';
import { packWork } from '../src/game/exhibit';
import { houseTree } from '../src/game/house';
import { nameOf, weekOf } from '../src/game/weekly';

/** The real server, on an in-memory store, answering the page's own requests. */
async function openGallery(page: Page) {
  const m = new Map<string, string>();
  const files: Files = {
    list: async (p) => [...m.keys()].filter((k) => k.startsWith(p)),
    read: async (p) => m.get(p) ?? null,
    write: async (p, body, once) => void (once && m.has(p) ? 0 : m.set(p, body)),
    remove: async (ps) => ps.forEach((p) => m.delete(p)),
  };
  const serve = createGallery(files);
  const ask = async (ip: string, method: string, url: string, body?: string) =>
    serve(new Request(url, { method, body, headers: { 'content-type': 'application/json', 'x-real-ip': ip } }));
  await page.route('**/api/gallery**', async (route) => {
    const r = route.request();
    const res = await ask('203.0.113.1', r.method(), r.url(), r.postData() ?? undefined);
    await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
  });
  return { ask, files };
}

const week = weekOf();

test('the tree of the week: start it, show it, walk the gallery, bow, report, take it down', async ({ page }) => {
  test.slow();
  const { ask, files } = await openGallery(page);
  const neighbour = houseTree(week, 1);
  await ask('198.51.100.4', 'POST', 'http://x/api/gallery', JSON.stringify({ action: 'show', week, visitor: 'ab'.repeat(16), name: [8, 14], work: packWork(neighbour.work) }));

  await page.goto('/#/challenges');
  await page.getByTestId('weekly-start').click();
  await expect(page.getByTestId('weekly-hud')).toContainText('3 years left to grow');

  await page.getByTestId('show-tree').click();
  const name = (await page.locator('.name-pick').nth(1).textContent())!;
  await page.locator('.name-pick').nth(1).click();
  await page.getByTestId('confirm-show').click();

  const hall = page.getByTestId('exhibition');
  await expect(hall).toHaveAttribute('data-door', 'open');
  await expect(page.getByTestId('hall-title')).toContainText(name);
  await expect(page.getByTestId('hall-title')).toContainText('Your tree');
  // Theirs, the neighbour's, and three from the studio while the hall is quiet.
  await expect(hall).toHaveAttribute('data-count', '5', { timeout: 30_000 });
  await expect(hall.locator('canvas')).toBeVisible();

  await page.getByRole('button', { name: 'Next tree' }).click();
  await expect(page.getByTestId('hall-title')).toContainText(nameOf([8, 14]));
  await page.getByTestId('bow').click();
  await expect(page.getByTestId('bow')).toContainText('Bowed');
  await expect(page.getByTestId('bow')).toContainText('1');
  await expect.poll(async () => (await files.list(`b/${week}/`)).length).toBe(1);

  await page.getByRole('button', { name: 'Report this tree' }).click();
  await page.getByTestId('confirm-report').click();
  await expect(hall).toHaveAttribute('data-count', '4');
  expect(await files.list(`r/${week}/`)).toHaveLength(1);
  await page.keyboard.press('Escape');

  await expect(page.getByTestId('weekly-hud')).toContainText(`On show as ${name}`);
  await page.getByTestId('show-tree').click();
  await page.getByRole('button', { name: 'Take it down' }).click();
  await expect(page.getByTestId('show-tree')).toHaveText('Show it');
  expect(await files.list(`e/${week}/`)).toHaveLength(1);
});

test('a gallery that is not open yet still has the studio’s trees, and says so', async ({ page }) => {
  await page.route('**/api/gallery**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"closed":true}' }));
  await page.goto('/#/challenges');
  await page.getByTestId('walk-gallery').click();
  const hall = page.getByTestId('exhibition');
  await expect(hall).toHaveAttribute('data-door', 'closed');
  await expect(hall).toHaveAttribute('data-count', '3', { timeout: 30_000 });
  await expect(hall).toContainText('opens to everyone soon');
  await expect(hall).toContainText('From the studio');
  await expect(page.getByTestId('bow')).toHaveCount(0);
  await page.getByRole('button', { name: 'Leave the gallery' }).click();
  await expect(page.getByTestId('weekly')).toBeVisible();
});
