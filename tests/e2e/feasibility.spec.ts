import { expect,test } from '@playwright/test';

test.beforeEach(async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  (page as typeof page & {appErrors:string[]}).appErrors=errors;
  await page.route('https://**/*',route=>route.abort());
  await page.goto('/');
  await page.getByText('Phase 3 declared-input reference calculator',{exact:false}).click();
  await expect(page.getByTestId('overall-status')).toHaveText('UNKNOWN');
});
test.afterEach(async({page})=>expect((page as typeof page & {appErrors:string[]}).appErrors).toEqual([]));

test('seed arithmetic, evidence gates and road conflicts remain explicit offline',async({page})=>{
  await expect(page.getByTestId('max-gfa')).toContainText('16,000');
  await expect(page.getByTestId('osr-minimum')).toContainText('225');
  await expect(page.getByTestId('residential-minimum')).toContainText('1,200');
  await expect(page.getByTestId('rule-far').locator('.rule-status')).toHaveText('PASS');
  await expect(page.getByTestId('rule-access-evidence').locator('.rule-status')).toHaveText('UNKNOWN');
  await expect(page.getByTestId('rule-building-geometry').locator('.rule-status')).toHaveText('UNKNOWN');
  await expect(page.getByTestId('rule-retail-overlay').locator('.rule-status')).toHaveText('NOT APPLICABLE');
  await expect(page.getByTestId('road-conflict-warning')).toContainText('not verified legal road boundaries');
  await expect(page.getByTestId('road-conflict-warning')).toContainText('3 mapped roads');
  await page.getByTestId('rule-far').locator('summary').click();
  await expect(page.getByTestId('rule-far')).toContainText('12 final paragraph');
  await expect(page.getByTestId('rule-far')).toContainText('2013-05-16');
});

test('passing OSR does not override a failed residential minimum',async({page})=>{
  await page.getByLabel('Qualifying open space',{exact:true}).fill('1000');
  await page.getByLabel('Permeable planting area',{exact:true}).fill('500');
  await expect(page.getByTestId('rule-osr').locator('.rule-status')).toHaveText('PASS');
  await expect(page.getByTestId('rule-residential-open').locator('.rule-status')).toHaveText('FAIL');
  await expect(page.getByTestId('rule-combined-open').locator('.rule-status')).toHaveText('FAIL');
  await expect(page.getByTestId('overall-status')).toHaveText('FAIL');
  await page.getByLabel('Qualifying open space',{exact:true}).fill('1200');
  await page.getByLabel('Permeable planting area',{exact:true}).fill('600');
  await expect(page.getByTestId('overall-status')).toHaveText('UNKNOWN');
});

test('10,000 m² is not confused with above 10,000 m²',async({page})=>{
  await page.getByLabel('Largest floor area',{exact:true}).fill('2500');
  await page.getByLabel('Hypothetical GFA',{exact:true}).fill('10000');
  await expect(page.getByTestId('rule-use').locator('.rule-status')).toHaveText('PASS');
  await expect(page.getByTestId('rule-high-access').locator('.rule-status')).toHaveText('UNKNOWN');
  await page.getByText('Clearances, openings & conditional access inputs').click();
  await page.getByLabel('Distance to station platform boundary',{exact:true}).fill('500.01');
  await page.getByLabel('Hypothetical GFA',{exact:true}).fill('10000.01');
  await expect(page.getByTestId('rule-use').locator('.rule-status')).toHaveText('FAIL');
});

test('missing and invalid numeric values are not silently replaced',async({page})=>{
  await page.getByLabel('Qualifying open space',{exact:true}).fill('');
  await expect(page.getByTestId('rule-osr').locator('.rule-status')).toHaveText('UNKNOWN');
  await expect(page.getByTestId('overall-status')).toHaveText('UNKNOWN');
  await page.getByLabel('Hypothetical GFA',{exact:true}).fill('-1');
  await expect(page.getByTestId('rule-inputs').locator('.rule-status')).toHaveText('FAIL');
  await expect(page.getByTestId('rule-far').locator('.rule-status')).toHaveText('UNKNOWN');
  await expect(page.getByTestId('overall-status')).toHaveText('FAIL');
});

test('rapid scenario updates and parcel edits cannot leave stale calculations',async({page})=>{
  await page.getByLabel('Largest floor area',{exact:true}).fill('1500');
  for(const value of ['3500','4500','5500','6000'])await page.getByLabel('Hypothetical GFA',{exact:true}).fill(value);
  await expect(page.getByTestId('osr-minimum')).toContainText('450');
  await expect(page.getByTestId('rule-far')).toContainText('Declared GFA 6,000');
  await page.getByLabel('Parcel coordinates in EPSG:32647').fill('667600,1531000\n667660,1531000\n667660,1531050\n667600,1531050');
  await page.getByRole('button',{name:'Apply coordinates'}).click();
  await expect(page.getByTestId('max-gfa')).toContainText('12,000');
  await expect(page.getByTestId('residential-minimum')).toContainText('900');
  await expect(page.getByTestId('osr-minimum')).toContainText('450');
  await expect(page.getByTestId('rule-height').locator('.rule-status')).toHaveText('UNKNOWN');
});
