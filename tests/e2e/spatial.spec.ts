import {test,expect} from '@playwright/test';

test.beforeEach(async({page})=>{
  await page.route('https://**/*',route=>route.abort());
  await page.goto('/');
  await expect(page.getByTestId('design-A-status')).toContainText('UNKNOWN');
});
test('two measured designs, independent rules, floor schedules and licensed context work offline',async({page})=>{
  const comparison=page.getByTestId('design-comparison');
  await expect(comparison).toContainText('3,000 m²');
  await expect(comparison).toContainText('9.6 m / 3 generated storeys');
  await expect(comparison).toContainText('16 m / 5 generated storeys');
  await comparison.screenshot({path:'test-results/review/regression/phase-5-comparison.png'});
  for(const id of ['A','B']){
    const design=page.getByTestId(`design-${id}`);
    await design.getByText(`Design ${id} regulation checklist`,{exact:false}).click();
    await expect(page.getByTestId(`design-${id}-rule-building-geometry`).locator('.rule-status')).toHaveText('PASS');
    await expect(page.getByTestId(`design-${id}-rule-access-evidence`).locator('.rule-status')).toHaveText('UNKNOWN');
    await expect(page.getByTestId(`design-${id}-rule-retail-overlay`).locator('.rule-status')).toHaveText('NOT APPLICABLE');
    await design.getByText('Measured floor schedule',{exact:false}).click();
    await expect(design.locator('tfoot')).toContainText('3,000');
  }
  await page.getByText('Surrounding buildings, height provenance & coverage',{exact:true}).click();
  await expect(page.getByRole('region',{name:'3D designs and spatial compliance'})).toContainText('134 real closed building-way footprints');
  await expect(page.locator('.context-register li')).toHaveCount(134);
  await expect(page.getByTestId('road-conflict-warning')).toContainText('3 mapped roads');
});
test('Three.js envelope and both designs render, camera resets and context toggles',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  const controls=page.getByRole('group',{name:'3D map controls'});
  for(const [label,file] of [['Envelope','envelope'],['Design A','design-a'],['Design B','design-b']]){
    await controls.getByRole('button',{name:label,exact:true}).click();
    await expect(controls.getByRole('button',{name:label,exact:true})).toHaveAttribute('aria-pressed','true');
    await page.waitForTimeout(650);
    await page.locator('.map-panel').screenshot({path:`test-results/review/regression/phase-5-${file}.png`});
  }
  await controls.getByLabel('Surroundings').uncheck();await controls.getByRole('button',{name:'Reset camera'}).click();
  await expect(page.locator('.three-instruction')).toContainText('right-drag');
  expect(errors).toEqual([]);
});
test('height failure is visible and is not clamped to a compliant design',async({page})=>{
  await page.getByLabel('Design B storeys',{exact:true}).fill('7');
  await expect(page.getByTestId('design-B-status')).toContainText('FAIL');
  await expect(page.getByTestId('design-B')).toContainText('exceeds the approved scenario cap');
  await expect(page.getByTestId('design-comparison')).toContainText('22.4 m / 7 requested');
  await expect(page.getByTestId('design-comparison')).toContainText('No building generated');
  await expect(page.getByTestId('design-comparison')).toContainText('UNKNOWN — no generated building');
  await page.getByTestId('design-B').getByText('Design B regulation checklist',{exact:false}).click();
  await expect(page.getByTestId('design-B-rule-scenario-cap').locator('.rule-status')).toHaveText('FAIL');
  await page.getByTestId('design-B').screenshot({path:'test-results/review/regression/phase-5-failure.png'});
});
test('rapid design edits never retain the obsolete worker schedule',async({page})=>{
  const field=page.getByLabel('Design target GFA (m²)',{exact:true});
  for(const value of ['2000','4000','2500','3600'])await field.fill(value);
  await expect(page.getByTestId('design-comparison')).toContainText('3,600 m²');
  await expect(page.getByTestId('design-comparison')).not.toContainText('2,500 m²');
  await page.getByLabel('Floor-to-floor height (m)',{exact:true}).fill('4.5');
  await expect(page.getByTestId('design-B-status')).toContainText('FAIL');
  await page.getByLabel('Floor-to-floor height (m)',{exact:true}).fill('3.2');
  await expect(page.getByTestId('design-B-status')).toContainText('UNKNOWN');
  await page.getByLabel('Design target GFA (m²)',{exact:true}).fill('');
  await expect(page.getByRole('region',{name:'3D designs and spatial compliance'})).toContainText('Invalid design inputs');
  await expect(page.getByTestId('design-A')).toHaveCount(0);
  await field.fill('3000');
  await page.getByLabel('Design B storeys',{exact:true}).fill('3');
  await expect(page.getByRole('region',{name:'3D designs and spatial compliance'})).toContainText('Design A must have fewer storeys');
  await expect(page.getByTestId('design-A')).toHaveCount(0);
});
test('empty buildable envelope and missing frontage never display an old design',async({page})=>{
  await page.getByLabel('Parcel coordinates in EPSG:32647').fill('667600,1531000\n667602,1531000\n667602,1531002\n667600,1531002');
  await page.getByRole('button',{name:'Apply coordinates'}).click();
  await expect(page.getByTestId('design-A')).toHaveCount(0);
  await page.getByLabel('Road frontage',{exact:true}).selectOption('0');
  await expect(page.getByTestId('design-A-status')).toContainText('FAIL');
  await expect(page.getByRole('region',{name:'3D designs and spatial compliance'})).toContainText('No full-height buildable envelope');
  await page.locator('.spatial-panel').screenshot({path:'test-results/review/regression/phase-5-empty-envelope.png'});
});
test('desktop and mobile views retain comparison and plans without horizontal page overflow',async({page})=>{
  await page.screenshot({path:'test-results/review/regression/phase-5-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'test-results/review/regression/phase-5-mobile.png',fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await expect(page.getByTestId('design-A').getByRole('img')).toHaveCount(1);
  await expect(page.getByLabel('Canonical measured plan; available without WebGL').first()).toBeVisible();
});
test('WebGL failure retains measured plans, legal gates and coordinate updates',async({page})=>{
  await page.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement,type:string,...args:unknown[]){
      if(type==='webgl'||type==='webgl2')return null;
      return Reflect.apply(original,this,[type,...args]);
    } as typeof original;
  });
  await page.reload();
  await expect(page.getByText('WebGL unavailable. Use the coordinate editor below to edit the local map.')).toBeVisible();
  await expect(page.getByTestId('design-A-status')).toContainText('UNKNOWN');
  await page.getByLabel('Design target GFA (m²)',{exact:true}).fill('2400');
  await expect(page.getByTestId('design-comparison')).toContainText('2,400 m²');
  await page.locator('.spatial-panel').screenshot({path:'test-results/review/regression/phase-5-webgl-fallback.png'});
});

