import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { challengeDef, evaluateChallenge, variantDef } from '../src/game/challenges';
import { analyze } from '../src/game/scoring';
import { prune } from '../src/tree/ops';
import type { TreeState } from '../src/tree/types';

/** Read the active tree straight from storage – what the player would get back after a reload. */
async function savedActive(page: Page) {
  return page.evaluate(() => {
    const prof = JSON.parse(localStorage.getItem('bonsai.v1.profile') ?? 'null');
    const id = prof?.activeTreeId as string | undefined;
    if (!id) return null;
    const raw = localStorage.getItem(`bonsai.v1.tree.${id}`);
    if (!raw) return null;
    const rec = JSON.parse(raw).record;
    return {
      id,
      name: rec.name as string,
      branches: Object.keys(rec.work.tree.branches).length,
      day: rec.work.tree.day as number,
      cuts: rec.work.tree.stats.cuts as number,
      tree: rec.work.tree,
      pot: rec.work.pot,
    };
  });
}

async function open(page: Page) {
  await page.goto('/');
  await expect(page.locator('[data-testid=viewport] canvas')).toBeVisible();
  // Let the first frames render.
  await page.waitForTimeout(600);
}

/** Wait until the camera has finished gliding: the stage reports the same pot position twice running. */
async function cameraAtRest(page: Page) {
  const viewport = page.getByTestId('viewport');
  let last = '';
  let still = 0;
  for (let i = 0; i < 60 && still < 3; i++) {
    await page.waitForTimeout(250);
    const now = (await viewport.getAttribute('data-tree-bottom')) ?? '';
    still = now && now === last ? still + 1 : 0;
    last = now;
  }
}

async function waitSaved(page: Page) {
  await expect(page.getByTestId('save-badge')).toHaveText(/Saved/);
}

test('first session: select, cut, undo, redo and survive a reload', async ({ page }) => {
  await open(page);
  await waitSaved(page);
  const before = await savedActive(page);
  expect(before).not.toBeNull();

  // Keyboard path to select a branch (accessible alternative to tapping).
  await page.keyboard.press(']');
  await expect(page.getByTestId('cut-button')).toBeEnabled();
  await page.getByTestId('cut-button').click();
  await page.waitForTimeout(700);
  await waitSaved(page);
  const afterCut = await savedActive(page);
  expect(afterCut!.branches).toBeLessThan(before!.branches);
  expect(afterCut!.cuts).toBe(1);

  await page.getByTestId('undo').click();
  await page.waitForTimeout(700);
  expect((await savedActive(page))!.branches).toBe(before!.branches);

  await page.getByTestId('redo').click();
  await page.waitForTimeout(700);
  expect((await savedActive(page))!.branches).toBe(afterCut!.branches);

  await page.reload();
  await expect(page.locator('[data-testid=viewport] canvas')).toBeVisible();
  const reloaded = await savedActive(page);
  expect(reloaded!.id).toBe(before!.id);
  expect(reloaded!.branches).toBe(afterCut!.branches);
  // Undo history is per session; the edit itself persisted.
  await expect(page.getByTestId('undo')).toBeDisabled();
});

test('tapping the tree selects a branch; dragging only turns the camera', async ({ page }) => {
  await open(page);
  const box = (await page.getByTestId('viewport').boundingBox())!;
  const before = await savedActive(page);

  // A drag across the tree must not select or cut anything.
  await page.mouse.move(box.x + 80, box.y + 260);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 80 + i * 18, box.y + 260 + i * 2);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(page.getByTestId('cut-button')).toHaveCount(0);

  // Tap around the canopy until a branch is chosen.
  let selected = false;
  outer: for (let y = 120; y <= 420; y += 30) {
    for (let x = 60; x <= box.width - 60; x += 35) {
      await page.touchscreen.tap(box.x + x, box.y + y);
      if (await page.getByTestId('cut-button').count()) {
        selected = true;
        break outer;
      }
    }
  }
  expect(selected).toBe(true);
  await expect(page.getByTestId('panel-prune')).toContainText(/branch|Twig|Trunk/);
  expect((await savedActive(page))!.branches).toBe(before!.branches);
});

test('shaping with a handle changes real branch geometry', async ({ page }) => {
  await open(page);
  await page.getByTestId('tool-shape').click();
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  const tip = page.locator('.handle.tip');
  await expect(tip).toBeVisible();
  // The camera glides to frame the tree above the taller Shape panel; grab the handle once it rests.
  await cameraAtRest(page);
  const sel = await page.evaluate(() => document.querySelector('.panel-title')?.textContent);
  expect(sel).toBeTruthy();
  const before = await savedActive(page);
  const b = (await tip.boundingBox())!;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 4, cy - i * 8);
  await page.mouse.up();
  // The save is debounced: wait for the bend itself to reach storage, not for a badge that may predate it.
  await expect.poll(async () => (await savedActive(page))!.tree.stats.bends).toBe(before!.tree.stats.bends + 1);
  await waitSaved(page);
  const after = await savedActive(page);
  const changed = Object.keys(after!.tree.branches).some((id) => {
    const a = after!.tree.branches[id].shape;
    const p = before!.tree.branches[id]?.shape;
    return p && (Math.abs(a.divergence - p.divergence) > 1e-4 || Math.abs(a.roll - p.roll) > 1e-4);
  });
  expect(changed).toBe(true);
});

test('wire, growth and pot changes are real and saved', async ({ page }) => {
  await open(page);
  await page.getByTestId('tool-wire').click();
  // Step through branches until one is thin enough to take wire (trunk wood is refused).
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press(']');
    if (await page.getByTestId('apply-wire').isEnabled()) break;
  }
  await page.getByTestId('apply-wire').click();
  await page.waitForTimeout(500);
  await waitSaved(page);
  let saved = await savedActive(page);
  expect(Object.values(saved!.tree.branches).some((b) => (b as { wire: unknown }).wire)).toBe(true);

  await page.getByTestId('tool-grow').click();
  const day = saved!.day;
  await page.getByTestId('grow-season').click();
  await page.waitForTimeout(800);
  await waitSaved(page);
  saved = await savedActive(page);
  expect(saved!.day).toBe(day + 90);

  await page.getByTestId('tool-pot').click();
  await page.getByRole('button', { name: 'Oval' }).click();
  await page.waitForTimeout(600);
  await waitSaved(page);
  expect((await savedActive(page))!.pot.shape).toBe('oval');
});

test('a challenge: the brief first, then three judges, then a season of rest', async ({ page }) => {
  await open(page);
  await page.getByTestId('tab-challenges').click();
  await page.getByTestId('variant-exhibition-pine').click();
  await page.getByTestId('begin-challenge').click();
  const hud = page.getByTestId('challenge-hud');
  await expect(hud).toBeVisible();

  // Too many branches: the tree can't be presented yet, and no mark leaks out.
  await expect(hud).toContainText('To do');
  await page.getByTestId('submit-challenge').click();
  await expect(page.getByTestId('hud-detail')).toContainText('primary branches');
  await expect(page.getByTestId('sheet-challengeResult')).toHaveCount(0);
  await page.getByTestId('submit-challenge').click();
  await waitSaved(page);

  // Prune with the real rules until it meets the brief, as a player would.
  const saved = (await savedActive(page))!;
  const def = challengeDef('exhibition')!;
  const variant = variantDef('exhibition', 'exhibition-pine')!;
  const record = await page.evaluate((id) => JSON.parse(localStorage.getItem(`bonsai.v1.tree.${id}`)!).record, saved.id);
  const unmet = (tree: TreeState) =>
    evaluateChallenge({ ...record, work: { ...record.work, tree } }, def, variant, 0.35).requirements.filter((q) => !q.met).length * 100 +
    analyze({ ...record.work, tree }, 0.35).facts.crossings * 5 +
    analyze({ ...record.work, tree }, 0.35).facts.primaries;
  let tree: TreeState = record.work.tree;
  for (let i = 0; i < 12 && unmet(tree) >= 100; i++) {
    const options = Object.values(tree.branches)
      .filter((b) => b.kind === 'branch' && tree.branches[b.parentId!]?.kind === 'trunk')
      .flatMap((b) => {
        const r = prune(tree, b.id, 0);
        return r.ok ? [r.tree] : [];
      });
    tree = options.sort((x, y) => unmet(x) - unmet(y))[0]!;
  }
  expect(unmet(tree)).toBeLessThan(100);
  await page.evaluate(
    ([id, t]) => {
      const key = `bonsai.v1.tree.${id}`;
      const file = JSON.parse(localStorage.getItem(key as string)!);
      file.record.work.tree = t;
      localStorage.setItem(key as string, JSON.stringify(file));
    },
    [saved.id, tree] as const,
  );
  await page.reload();
  await cameraAtRest(page);

  await expect(page.getByTestId('submit-challenge')).toHaveText('Present');
  await page.getByTestId('submit-challenge').click();
  await expect(page.getByTestId('sheet-challengeResult')).toBeVisible();
  const marks = await Promise.all(['ishi', 'kaede', 'sen'].map(async (j) => Number(await page.getByTestId(`mark-${j}`).textContent())));
  const score = Number(await page.getByTestId('result-score').textContent());
  expect(score).toBe(Math.round((marks[0]! + marks[1]! + marks[2]!) / 3));
  await page.getByRole('button', { name: 'Back to the tree' }).click();
  await expect(hud).toContainText('the panel returns in 90 days');
  await page.getByTestId('tab-challenges').click();
  await expect(page.getByTestId('variant-exhibition-pine')).toContainText(`best ${score}`);
});

test('portrait capture lands in the gallery', async ({ page }) => {
  await open(page);
  await page.getByTestId('tab-gallery').click();
  await page.getByRole('button', { name: 'Portrait' }).first().click();
  await expect(page.getByTestId('portrait')).toBeVisible();
  await page.waitForTimeout(800);
  await page.getByTestId('capture').click();
  await expect(page.getByText('Portrait saved to your Gallery.')).toBeVisible();
  await page.getByRole('button', { name: 'Close portrait mode' }).click();
  await expect(page.locator('.portrait-tile')).toHaveCount(1);
});

test('collection: new tree, rename and delete', async ({ page }) => {
  await open(page);
  await page.getByTestId('tab-collection').click();
  await page.getByTestId('new-tree').click();
  await page.getByTestId('species-pine').click();
  await page.getByTestId('plant').click();
  await expect(page.locator('.tree-title')).toContainText('Pine');
  await page.getByTestId('tab-collection').click();
  await expect(page.getByTestId('tree-card')).toHaveCount(2);
  await page.getByRole('button', { name: /Options for .*Pine/ }).click();
  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('Tree name').fill('Storm Pine');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByTestId('collection')).toContainText('Storm Pine');
  await page.getByRole('button', { name: 'Options for Storm Pine' }).click();
  await page.getByRole('button', { name: 'Delete tree' }).click();
  await page.getByTestId('confirm-delete').click();
  await expect(page.getByTestId('tree-card')).toHaveCount(1);
  await page.reload();
  await page.getByTestId('tab-collection').click();
  await expect(page.getByTestId('tree-card')).toHaveCount(1);
});

test('a slider drag is exactly one undo step', async ({ page }) => {
  await open(page);
  await page.getByTestId('tool-surface').click();
  const before = await page.evaluate(() => {
    const id = JSON.parse(localStorage.getItem('bonsai.v1.profile')!).activeTreeId;
    return JSON.parse(localStorage.getItem(`bonsai.v1.tree.${id}`)!).record.work.surface.moss as number;
  });
  const slider = page.getByLabel('Moss');
  const b = (await slider.boundingBox())!;
  await page.mouse.move(b.x + 4, b.y + b.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + 4 + (i * (b.width - 8)) / 8, b.y + b.height / 2);
  await page.mouse.up();
  await page.waitForTimeout(700);
  await waitSaved(page);
  const moss = async () =>
    page.evaluate(() => {
      const id = JSON.parse(localStorage.getItem('bonsai.v1.profile')!).activeTreeId;
      return JSON.parse(localStorage.getItem(`bonsai.v1.tree.${id}`)!).record.work.surface.moss as number;
    });
  expect(await moss()).toBeGreaterThan(before + 0.3);
  await page.getByTestId('undo').click();
  await page.waitForTimeout(700);
  expect(await moss()).toBeCloseTo(before, 5);
});

test('a collection backup restores deleted trees', async ({ page }) => {
  await open(page);
  await page.getByTestId('tab-collection').click();
  await page.getByTestId('open-settings').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Back up collection' }).click()]);
  const file = await download.path();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('tree-card')).toHaveCount(1);
  await page.getByRole('button', { name: /^Options for / }).click();
  await page.getByRole('button', { name: 'Delete tree' }).click();
  await page.getByTestId('confirm-delete').click();
  await expect(page.getByTestId('tree-card')).toHaveCount(0);
  await page.getByTestId('open-settings').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Restore backup' }).click()]);
  await chooser.setFiles(file);
  await expect(page.getByText(/Imported 1 tree/)).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('tree-card')).toHaveCount(1);
});

test('the tree and its pot stay clear of every tool panel', async ({ page }) => {
  await open(page);
  for (const tool of ['shape', 'grow', 'pot', 'view']) {
    await page.getByTestId(`tool-${tool}`).click();
    // Let the camera glide to its new resting pose.
    await cameraAtRest(page);
    const panelTop = (await page.getByTestId(`panel-${tool}`).boundingBox())!.y;
    const viewport = page.getByTestId('viewport');
    const view = (await viewport.boundingBox())!;
    // Underside of the pot and stand, as the stage last drew it.
    const stand = Number(await viewport.getAttribute('data-tree-bottom'));
    expect(stand, `${tool}: the stage reports where the pot ends`).toBeGreaterThan(0);
    expect(view.y + stand, `${tool}: pot above the panel`).toBeLessThan(panelTop + 4);
  }
});

test('shape handles do not leak onto other tabs', async ({ page }) => {
  await open(page);
  await page.getByTestId('tool-shape').click();
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await expect(page.locator('.handle.tip')).toBeVisible();
  await page.getByTestId('tab-collection').click();
  await expect(page.locator('.handle.tip')).toBeHidden();
});

test('a season plays as a time-lapse that can be skipped, and is saved before it ends', async ({ page }) => {
  await open(page);
  await waitSaved(page);
  const before = await savedActive(page);
  await page.getByTestId('tool-grow').click();
  await page.getByTestId('grow-year').click();
  await expect(page.getByTestId('passing')).toBeVisible();
  await expect.poll(async () => (await savedActive(page))!.day).toBe(before!.day + 360);
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByTestId('passing')).toHaveCount(0);
  // The panel is back and usable, and the grown tree can be undone.
  await expect(page.getByTestId('grow-week')).toBeEnabled();
  await page.getByTestId('undo').click();
  await expect.poll(async () => (await savedActive(page))!.day).toBe(before!.day);
});

test('opens without a connection once visited', async ({ page, context }) => {
  await open(page);
  await waitSaved(page);
  const before = await savedActive(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-testid=viewport] canvas')).toBeVisible();
  expect((await savedActive(page))!.id).toBe(before!.id);
  // Growing runs in its own worker file: that has to be there too.
  await page.getByTestId('tool-grow').click();
  await page.getByTestId('grow-week').click();
  await expect.poll(async () => (await savedActive(page))!.day).toBe(before!.day + 7);
  await context.setOffline(false);
});

test('the heirloom keeps real time: planted in winter, it has lived a spring by the next visit', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-12-25T10:00:00'));
  await open(page);
  await page.getByTestId('tab-collection').click();
  await page.getByTestId('plant-heirloom').click();
  await page.getByLabel('Name').fill('Grandmother');
  await page.getByRole('button', { name: 'Northern half' }).click();
  await page.getByTestId('plant').click();
  await expect(page.locator('.tree-title')).toContainText('Winter · ');
  await page.getByTestId('tool-grow').click();
  await expect(page.getByTestId('almanac')).toContainText('Self-heal sprouts');
  await expect(page.getByTestId('grow-season')).toHaveCount(0);
  await waitSaved(page);
  const planted = (await savedActive(page))!;

  await page.clock.setSystemTime(new Date('2027-05-20T10:00:00'));
  await page.reload();
  await expect(page.getByTestId('passing')).toBeVisible();
  await expect.poll(async () => (await savedActive(page))!.day).toBeGreaterThan(planted.day + 130);
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('.tree-title')).toContainText('Spring · ');
  await expect(page.getByTestId('undo')).toBeDisabled();
  expect((await savedActive(page))!.branches).toBeGreaterThan(planted.branches);

  // It has its own place in the collection, and there is only one.
  await page.getByTestId('tab-collection').click();
  await expect(page.getByTestId('heirloom-card')).toContainText('Grandmother');
  await expect(page.getByTestId('plant-heirloom')).toHaveCount(0);
});

test('a life film remembers cuts, forgets what was undone, and saves as a video', async ({ page }) => {
  // Drawing every frame without a graphics chip takes a while.
  test.slow();
  await open(page);
  const moments = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve, reject) => {
          const req = indexedDB.open('bonsai-studio');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const all = req.result.transaction('moments').objectStore('moments').getAll();
            all.onsuccess = () => {
              req.result.close();
              resolve((all.result as { kind: string }[]).map((m) => m.kind));
            };
          };
        }),
    );
  // Nothing has happened yet: the film says so instead of playing a still.
  await page.getByTestId('tool-view').click();
  await page.getByTestId('open-film').click();
  await expect(page.getByTestId('film')).toHaveAttribute('data-status', 'empty');
  await page.getByRole('button', { name: 'Close film' }).click();

  await page.getByTestId('tool-prune').click();
  const cut = async () => {
    await page.getByRole('button', { name: 'Select previous branch' }).click();
    await page.getByTestId('cut-button').click();
  };
  await cut();
  await expect.poll(moments).toEqual(['start', 'cut']);
  await cut();
  await expect.poll(moments).toEqual(['start', 'cut', 'cut']);
  await page.getByTestId('undo').click();
  await expect.poll(moments).toEqual(['start', 'cut']);

  // It is still there after a reload, and becomes a real video file.
  await page.reload();
  await page.getByTestId('tool-view').click();
  await page.getByTestId('open-film').click();
  await expect(page.getByTestId('film')).toHaveAttribute('data-status', 'playing', { timeout: 15_000 });
  // Let the player learn how fast this machine draws, so it picks a fitting size.
  await page.waitForTimeout(2500);
  await page.getByTestId('make-film').click();
  await expect(page.getByTestId('film-download')).toBeVisible({ timeout: 180_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('film-download').click()]);
  expect(download.suggestedFilename()).toMatch(/-film\.mp4$/);
  const seconds = await page.evaluate(
    async (base64) => {
      const v = document.createElement('video');
      v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'video/mp4' }));
      await new Promise((ok, no) => {
        v.onloadeddata = ok;
        v.onerror = () => no(new Error(v.error?.message));
      });
      return v.duration;
    },
    readFileSync((await download.path())!).toString('base64'),
  );
  expect(seconds).toBeGreaterThan(4);
  expect(seconds).toBeLessThan(16);
});

test('deadwood: carve the trunk, strip a branch, and both are there after a reload', async ({ page }) => {
  await open(page);
  // First in line is the trunk itself.
  await page.getByRole('button', { name: 'Select next branch' }).click();
  await expect(page.getByTestId('strip-button')).toHaveText('Carve shari');
  await page.getByTestId('strip-button').click();
  await expect(page.getByTestId('panel-prune')).toContainText('wider');
  await expect(async () => {
    await page.getByRole('button', { name: 'Deselect branch' }).click();
    await page.getByRole('button', { name: 'Select previous branch' }).click();
    const parent = page.getByRole('button', { name: 'Select parent branch' });
    while (!/Primary/.test((await page.locator('.panel-title').textContent())!)) await parent.click();
    await expect(page.getByTestId('strip-button')).toHaveText('Make jin', { timeout: 500 });
  }).toPass();
  await page.getByTestId('strip-button').click();
  await expect(page.getByTestId('panel-prune')).toContainText('Jin');
  const bared = async () => {
    const t = (await savedActive(page))!.tree as TreeState;
    const all = Object.values(t.branches);
    return [all.filter((b) => b.shari).length, all.filter((b) => b.dead).length > 0];
  };
  await expect.poll(bared).toEqual([1, true]);
  await page.reload();
  await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible();
  expect(await bared()).toEqual([1, true]);
});

test('roots: repot, stand a tree on a rock, and grow a forest from a tray of saplings', async ({ page }) => {
  await open(page);
  const tree = async () => (await savedActive(page))!.tree as TreeState;
  const feet = (t: TreeState) => Object.values(t.branches).filter((b) => b.at).length;
  await page.getByTestId('tool-pot').click();
  await page.getByTestId('repot').click();
  await expect.poll(async () => (await tree()).roots?.combed ?? 0).toBeGreaterThan(0.3);
  await page.getByTestId('rock').click();
  await expect.poll(async () => !!(await tree()).rock).toBe(true);
  // A tree on a rock stands alone.
  await expect(page.getByTestId('companion')).toHaveCount(0);
  await page.getByRole('button', { name: 'Lift off the rock' }).click();
  await expect.poll(async () => !!(await tree()).rock).toBe(false);

  await page.getByTestId('tab-collection').click();
  await page.getByRole('button', { name: /new tree|start a tree/i }).first().click();
  await page.getByTestId('species-elm').click();
  await page.getByRole('button', { name: 'Forest planting' }).click();
  await page.getByTestId('plant').click();
  await expect.poll(async () => feet(await tree())).toBe(4);
  await page.getByTestId('tool-pot').click();
  await page.getByTestId('companion').click();
  await expect.poll(async () => feet(await tree())).toBe(5);
  await page.reload();
  await expect(page.getByTestId('viewport').locator('canvas')).toBeVisible();
  expect(feet(await tree())).toBe(5);
});

test('the apprenticeship: a lesson checks itself off as you work, and ends in a seal that stays', async ({ page }) => {
  await open(page);
  await page.getByTestId('tab-challenges').click();
  await page.getByTestId('lesson-root-over-rock').click();
  await page.getByTestId('begin-lesson').click();
  const hud = page.getByTestId('lesson-hud');
  await expect(hud).toContainText('0 of 3');
  await expect(hud).toContainText('Set the tree on a rock');

  await page.getByTestId('tool-pot').click();
  await page.getByTestId('rock').click();
  await expect(hud).toContainText('1 of 3');
  // Undoing the work undoes the step: it is the tree that is checked, not the taps.
  await page.getByTestId('undo').click();
  await expect(hud).toContainText('0 of 3');
  await page.getByTestId('redo').click();

  await page.getByTestId('tool-prune').click();
  for (let i = 0; i < 12 && !/2 of 3/.test((await hud.textContent())!); i++) {
    await page.keyboard.press(']');
    await page.getByTestId('cut-button').click();
    await page.waitForTimeout(500);
  }
  await expect(hud).toContainText('2 of 3');

  await page.getByTestId('tool-grow').click();
  await page.getByTestId('grow-year').click();
  await expect(page.getByTestId('lesson-button')).toHaveText('Seal it', { timeout: 30_000 });
  await page.getByTestId('lesson-button').click();
  await expect(page.getByTestId('lesson-done')).toBeVisible();
  // The tree is an ordinary tree now, and the seal survives a reload.
  await expect(hud).toHaveCount(0);
  await waitSaved(page);
  await page.reload();
  await page.getByTestId('tab-challenges').click();
  await expect(page.getByTestId('lesson-root-over-rock')).toHaveAccessibleName('Root over rock, sealed');
});
