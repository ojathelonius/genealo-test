import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const demoPath = fileURLToPath(new URL('../../public/demo.ged', import.meta.url));
const fixturePath = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const people = (page) => page.getByTestId('person-node');

async function expectWarningClearOfPeople(page) {
  const warning = await page.locator('.message-card').boundingBox();
  expect(warning).not.toBeNull();
  for (const person of await people(page).all()) {
    const box = await person.boundingBox();
    if (!box) continue;
    const overlaps = warning.x < box.x + box.width && warning.x + warning.width > box.x &&
      warning.y < box.y + box.height && warning.y + warning.height > box.y;
    expect(overlaps, `Warning overlaps ${await person.getAttribute('data-person-id')}`).toBe(false);
  }
}

async function openApp(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/');
  await expect(page.locator('#loading')).toBeHidden();
  await expect(people(page).first()).toBeVisible();
  return errors;
}

test('loads the complete demo and captures the desktop view', async ({ page }) => {
  const errors = await openApp(page);
  await expect(people(page)).toHaveCount(29);
  await expect(page.locator('#app')).toHaveAttribute('data-people-count', '29');
  await expect(page.locator('#app')).toHaveAttribute('data-groups', '1');
  await expect(page.locator('#app')).toHaveAttribute('data-fallback-groups', '0');
  await expect(page.locator('#file-status')).toContainText('Demo family · 29 people');
  await expect(page.locator('#message-region')).toBeHidden();
  await expect(page.locator('.person-accent')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/genealo-desktop.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('imports a local GEDCOM file and supports zoom and fit', async ({ page }) => {
  const errors = await openApp(page);
  await page.locator('#file-input').setInputFiles(demoPath);
  await expect(page.locator('#file-status')).toContainText('demo.ged · 29 people');
  await expect(people(page)).toHaveCount(29);

  const initialZoom = await page.locator('#zoom-level').textContent();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(async () => page.locator('#zoom-level').textContent()).not.toBe(initialZoom);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect(page.locator('#zoom-level')).not.toHaveText('');
  expect(errors).toEqual([]);
});

test('shows a persistent incomplete-tree warning for skipped people', async ({ page }) => {
  const errors = await openApp(page);
  await page.locator('#file-input').setInputFiles(fixturePath('unsupported-sex.ged'));
  await expect(people(page)).toHaveCount(3);
  await expect(page.locator('.message-summary')).toContainText('Incomplete tree: 1 of 4 people skipped.');
  await page.locator('.message-card summary').click();
  await expect(page.locator('.message-card li').first()).toContainText('Alex Example');
  await expectWarningClearOfPeople(page);
  await page.screenshot({ path: 'artifacts/genealo-warning.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('renders disconnected families and labels each group', async ({ page }) => {
  const errors = await openApp(page);
  await page.locator('#file-input').setInputFiles(fixturePath('disconnected.ged'));
  await expect(people(page)).toHaveCount(6);
  await expect(page.locator('#app')).toHaveAttribute('data-groups', '3');
  await expect(page.locator('.component-label')).toHaveCount(3);
  await page.screenshot({ path: 'artifacts/genealo-disconnected.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('uses the covered DAG fallback for extended relatives', async ({ page }) => {
  const errors = await openApp(page);
  await page.locator('#file-input').setInputFiles(fixturePath('extended.ged'));
  await expect(people(page)).toHaveCount(9);
  await expect(page.locator('#app')).toHaveAttribute('data-fallback-groups', '1');
  await expect(page.locator('.message-summary')).toContainText('Tree loaded with 1 warning.');
  expect(errors).toEqual([]);
});

test('keeps the current tree when a new file is invalid', async ({ page }) => {
  const errors = await openApp(page);
  await page.locator('#file-input').setInputFiles({
    name: 'invalid.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from('0 HEAD\n1 GEDC\n2 VERS 7.0\n1 CHAR UTF-8\n0 TRLR'),
  });
  await expect(page.getByRole('alert')).toContainText('Unsupported GEDCOM version');
  await expect(people(page)).toHaveCount(29);
  await expect(page.locator('#file-status')).toContainText('Demo family · 29 people');
  expect(errors).toEqual([]);
});

test('shows an explicit empty state when every person is skipped', async ({ page }) => {
  const errors = await openApp(page);
  await page.locator('#file-input').setInputFiles({
    name: 'unsupported.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from('0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Unknown /Person/\n1 SEX U\n0 TRLR'),
  });
  await expect(people(page)).toHaveCount(0);
  await expect(page.locator('#empty-state')).toBeVisible();
  await expect(page.locator('.message-summary')).toContainText('Incomplete tree: 1 of 1 people skipped.');
  expect(errors).toEqual([]);
});

test('keeps controls usable on a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors = await openApp(page);
  await expect(people(page)).toHaveCount(29);
  await expect(page.getByRole('button', { name: 'Open .ged', exact: true }).first()).toBeVisible();
  const initialZoom = await page.locator('#zoom-level').textContent();
  expect(Number.parseInt(initialZoom, 10)).toBeGreaterThanOrEqual(60);
  await page.screenshot({ path: 'artifacts/genealo-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(async () => page.locator('#zoom-level').textContent()).not.toBe(initialZoom);
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  const openButton = await page.locator('#open-button').boundingBox();
  expect(openButton.x).toBeGreaterThanOrEqual(0);
  expect(openButton.x + openButton.width).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});

test('opens dropped files and cleans up the drag overlay', async ({ page }) => {
  const errors = await openApp(page);
  const dataTransfer = await page.evaluateHandle(async () => {
    const transfer = new DataTransfer();
    const response = await fetch('/demo.ged');
    const text = await response.text();
    transfer.items.add(new File([text], 'dropped.ged', { type: 'text/plain' }));
    return transfer;
  });

  await page.dispatchEvent('body', 'dragenter', { dataTransfer });
  await expect(page.locator('#drop-overlay')).toBeVisible();
  await page.dispatchEvent('body', 'dragleave', { dataTransfer });
  await expect(page.locator('#drop-overlay')).toBeHidden();
  await page.dispatchEvent('body', 'dragenter', { dataTransfer });
  await page.dispatchEvent('body', 'drop', { dataTransfer });
  await expect(page.locator('#file-status')).toContainText('dropped.ged · 29 people');
  await expect(page.locator('#drop-overlay')).toBeHidden();
  await dataTransfer.dispose();
  expect(errors).toEqual([]);
});

test('keeps the newest selection when file reads finish out of order', async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(() => {
    const originalBuffer = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function (...args) {
      if (this.name === 'slow.ged') {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      return originalBuffer.apply(this, args);
    };
  });

  const makeGedcom = (name) => `0 HEAD
1 GEDC
2 VERS 5.5.1
1 CHAR UTF-8
0 @I1@ INDI
1 NAME ${name}
1 SEX M
0 TRLR`;
  await page.locator('#file-input').setInputFiles({
    name: 'slow.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(makeGedcom('Slow Person')),
  });
  await page.locator('#file-input').setInputFiles({
    name: 'fast.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from(makeGedcom('Fast Person')),
  });

  await expect(page.locator('#file-status')).toContainText('fast.ged · 1 person');
  await page.waitForTimeout(600);
  await expect(page.locator('#file-status')).toContainText('fast.ged · 1 person');
  await expect(people(page)).toHaveCount(1);
  await expect(people(page).first()).toHaveAttribute('aria-label', 'Fast Person');
  expect(errors).toEqual([]);
});

test('rejects malformed UTF-8 without replacing the current tree', async ({ page }) => {
  const errors = await openApp(page);
  const prefix = Buffer.from('0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR UTF-8\n0 @I1@ INDI\n1 NAME Bad /');
  const suffix = Buffer.from('/\n1 SEX M\n0 TRLR');
  await page.locator('#file-input').setInputFiles({
    name: 'invalid-utf8.ged',
    mimeType: 'application/octet-stream',
    buffer: Buffer.concat([prefix, Buffer.from([0xff]), suffix]),
  });
  await expect(page.getByRole('alert')).toContainText('not valid UTF-8');
  await expect(people(page)).toHaveCount(29);
  await expect(page.locator('#file-status')).toContainText('Demo family · 29 people');
  expect(errors).toEqual([]);
});

test('preserves current-tree warnings when a replacement import fails', async ({ page }) => {
  const errors = await openApp(page);
  await page.locator('#file-input').setInputFiles(fixturePath('unsupported-sex.ged'));
  await expect(page.locator('#message-region .message-summary')).toContainText('Incomplete tree: 1 of 4 people skipped.');

  await page.locator('#file-input').setInputFiles({
    name: 'invalid.ged',
    mimeType: 'text/plain',
    buffer: Buffer.from('0 HEAD\n1 GEDC\n2 VERS 7.0\n1 CHAR UTF-8\n0 TRLR'),
  });
  await expect(page.locator('#error-region').getByRole('alert')).toContainText('Unsupported GEDCOM version');
  await expect(page.locator('#message-region .message-summary')).toContainText('Incomplete tree: 1 of 4 people skipped.');
  await expect(people(page)).toHaveCount(3);

  await page.locator('#file-input').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a GEDCOM file'),
  });
  await expect(page.locator('#error-region').getByRole('alert')).toContainText('.ged extension');
  await expect(page.locator('#message-region .message-summary')).toContainText('Incomplete tree: 1 of 4 people skipped.');
  await expect(people(page)).toHaveCount(3);
  expect(errors).toEqual([]);
});
