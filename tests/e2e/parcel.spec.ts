import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  (page as typeof page & { appErrors: string[] }).appErrors = errors;
  // All remote services unavailable: local evidence and editing must still work.
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await expect(page.getByText('Geometry valid · zoning UNKNOWN')).toBeVisible();
  await expect(page.getByTestId('map')).toHaveAttribute('data-ready', 'true');
  await expect(page.getByText('Opening the map…')).not.toBeVisible();
});

test.afterEach(async ({ page }) => {
  expect((page as typeof page & { appErrors: string[] }).appErrors).toEqual([]);
});

test('approved seed, source attribution and legal uncertainty are visible', async ({ page }) => {
  await expect(page.getByTestId('site-area')).toContainText('4,000.0');
  await expect(page.getByLabel('Road frontage')).toHaveValue('0');
  await expect(page.getByLabel('Hypothetical road width')).toHaveValue('16');
  await expect(page.getByText('No property rights or development approval verified.')).toBeVisible();
  await expect(page.getByText('LEGAL FEASIBILITY')).toContainText('UNKNOWN');
  await expect(page.getByText('Mapped planning overlays')).toBeVisible();
  await expect(page.getByText('No authoritative overlay geometry is included.', { exact: false })).toBeVisible();
  await page.getByText('Source register & data licences').click();
  await expect(page.getByText('ODbL 1.0;', { exact: false })).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
});

test('an irregular edit updates area and invalidates previous frontage offline', async ({ page }) => {
  await page.getByLabel('Parcel coordinates in EPSG:32647').fill('667600,1531000\n667680,1531000\n667680,1531025\n667640,1531025\n667640,1531050\n667600,1531050');
  await page.getByRole('button', { name: 'Apply coordinates' }).click();
  await expect(page.getByTestId('site-area')).toContainText('3,000.0');
  await expect(page.getByLabel('Road frontage')).toHaveValue('');
  await page.getByLabel('Road frontage').selectOption('1');
  await expect(page.getByLabel('Road frontage')).toHaveValue('1');
  await page.getByLabel('Online basemap').uncheck();
  await expect(page.getByText('Local map mode', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Reset to approved parcel' }).click();
  await expect(page.getByTestId('site-area')).toContainText('4,000.0');
  await expect(page.getByLabel('Road frontage')).toHaveValue('0');
});

test('invalid geometry is rejected while geographic zoning stays unknown', async ({ page }) => {
  const editor = page.getByLabel('Parcel coordinates in EPSG:32647');
  await editor.fill('667600,1531000\n667680,1531050\n667680,1531000\n667600,1531050');
  await page.getByRole('button', { name: 'Apply coordinates' }).click();
  await expect(page.getByRole('complementary',{name:'Scenario details'}).getByText('The polygon is self-intersecting', { exact:false })).toBeVisible();
  await expect(page.getByTestId('site-area')).toContainText('—');
  await expect(page.getByLabel('Road frontage')).toBeDisabled();
  await editor.fill('100.55,13.84\n100.56,13.84\n100.56,13.85');
  await page.getByRole('button', { name: 'Apply coordinates' }).click();
  await expect(page.getByRole('complementary',{name:'Scenario details'}).getByText('Coordinates must be EPSG:32647 metres', { exact:false })).toBeVisible();
  await editor.fill('400000,1500000\n400080,1500000\n400080,1500050\n400000,1500050');
  await page.getByRole('button', { name: 'Apply coordinates' }).click();
  await expect(page.getByTestId('geographic-zoning')).toHaveText('UNKNOWN');
  await expect(page.getByTestId('geographic-containment')).toHaveText('UNKNOWN');
  await expect(page.getByTestId('site-area')).toContainText('4,000.0');
  await page.getByRole('button', { name: 'Undo boundary' }).click();
  await expect(page.getByRole('complementary',{name:'Scenario details'}).getByText('Coordinates must be EPSG:32647 metres', { exact:false })).toBeVisible();
});

test('malformed input is explained and mobile layout remains usable', async ({ page }) => {
  await page.setViewportSize({ width:390, height:844 });
  await page.getByLabel('Parcel coordinates in EPSG:32647').fill('not coordinates');
  await page.getByRole('button', { name: 'Apply coordinates' }).click();
  await expect(page.getByRole('alert')).toContainText('Line 1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name:'Reset to approved parcel' })).toBeVisible();
});

test('Terra Draw creates and edits an arbitrary polygon on the map', async ({ page }) => {
  await page.getByLabel('Online basemap').uncheck();
  await page.getByRole('button', { name: 'Draw new' }).click();
  // Fit animation settles before interacting with the real canvas.
  await page.waitForTimeout(650);
  const box = (await page.locator('canvas.maplibregl-canvas').boundingBox())!;
  const cx = box.x + box.width/2, cy = box.y + box.height/2;
  for (const [x,y] of [[cx-65,cy-45],[cx+65,cy-45],[cx+65,cy+45],[cx-65,cy+45],[cx-65,cy-45]]) {
    // Adapter updates its candidate coordinate on animation frames.
    await page.mouse.move(x,y);
    await page.waitForTimeout(80);
    await page.mouse.click(x,y);
    await page.waitForTimeout(80);
  }
  await expect(page.getByRole('button', { name: 'Edit boundary' })).toHaveAttribute('aria-pressed','true');
  await expect(page.getByLabel('Road frontage')).toHaveValue('');
  await expect(page.getByText('Geometry valid · zoning UNKNOWN')).toBeVisible();
  await expect(page.getByTestId('site-area')).not.toContainText('4,000.0');
  const previous = await page.getByTestId('site-area').textContent();
  await page.mouse.move(cx-65,cy-45);
  await page.mouse.down();
  await page.mouse.move(cx-85,cy-65,{steps:12});
  await page.mouse.up();
  await expect(page.getByTestId('site-area')).not.toHaveText(previous!);
  await expect(page.getByText('Geometry valid · zoning UNKNOWN')).toBeVisible();
  await page.getByRole('button', { name: 'Frontage', exact:true }).click();
  await expect(page.getByRole('button', { name: 'Frontage', exact:true })).toHaveAttribute('aria-pressed','true');
  const finalBox = (await page.locator('canvas.maplibregl-canvas').boundingBox())!;
  await page.mouse.click(finalBox.x+finalBox.width/2, finalBox.y+finalBox.height/2+45);
  await expect(page.getByLabel('Road frontage')).not.toHaveValue('');
});

test('rapid coordinate changes cannot display an obsolete worker result', async ({ page }) => {
  const editor = page.getByLabel('Parcel coordinates in EPSG:32647');
  for (const east of [667670,667660,667650,667640]) {
    await editor.fill(`667600,1531000\n${east},1531000\n${east},1531050\n667600,1531050`);
    await page.getByRole('button', { name:'Apply coordinates' }).click();
  }
  await expect(page.getByTestId('site-area')).toContainText('2,000.0');
  await expect(page.getByText('Geometry valid · zoning UNKNOWN')).toBeVisible();
});

test('coordinate editing survives unavailable WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
      if (kind.includes('webgl')) return null;
      return original.apply(this, [kind, ...args] as Parameters<typeof original>);
    } as typeof original;
  });
  await page.reload();
  await expect(page.getByText('WebGL unavailable.',{exact:false})).toBeVisible();
  await expect(page.getByLabel('Local projected map')).toBeVisible();
  await page.getByLabel('Parcel coordinates in EPSG:32647').fill('667600,1531000\n667640,1531000\n667640,1531050\n667600,1531050');
  await page.getByRole('button',{name:'Apply coordinates'}).click();
  await expect(page.getByTestId('site-area')).toContainText('2,000.0');
});
