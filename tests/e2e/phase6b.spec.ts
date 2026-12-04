import {test,expect} from '@playwright/test';
const output='test-results/review';

test('all supported types recalculate both measured 3D alternatives offline',async({page,browserName})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());await page.goto('/');
  const canvas=page.locator('canvas.maplibregl-canvas');
  for(const [use,gfa,storeys] of [['collective-residential',3000,3],['detached-house',300,1],['small-office',300,2]] as const){
    await page.getByLabel('Building type',{exact:true}).selectOption(use);
    await expect(page.getByTestId('design-A-status')).toContainText('UNKNOWN');
    await expect(page.getByTestId('design-comparison')).toContainText(`${gfa.toLocaleString('en-GB')} m²`);
    const controls=page.getByRole('group',{name:'3D map controls'});
    await controls.getByRole('button',{name:'Design A',exact:true}).click();
    if(await canvas.count()){
      await expect(canvas).toHaveAttribute('data-three-view','A');
      await expect.poll(async()=>Number(await canvas.getAttribute('data-three-gfa'))).toBeCloseTo(gfa,2);
      await expect(canvas).toHaveAttribute('data-three-storeys',String(storeys));
    }else await expect(page.getByLabel('Local projected map')).toBeVisible();
    if(browserName==='chromium'){
      await page.locator('.map-panel').screenshot({path:`${output}/${use}-3d.png`});
      await page.getByTestId('design-comparison').screenshot({path:`${output}/${use}-comparison.png`});
    }
    await controls.getByRole('button',{name:'Design B',exact:true}).click();
    if(await canvas.count()){await expect(canvas).toHaveAttribute('data-three-view','B');await expect.poll(async()=>Number(await canvas.getAttribute('data-three-gfa'))).toBeCloseTo(gfa,2);}
    if(browserName==='chromium')await page.locator('.map-panel').screenshot({path:`${output}/${use}-design-b.png`});
    await controls.getByRole('button',{name:'2D',exact:true}).click();
  }
  await expect(page.getByTestId('road-conflict-warning')).toContainText('3 mapped roads');
  expect(errors).toEqual([]);
});

test('office external activity, bounds, floor-height thresholds and rapid type changes',async({page})=>{
  await page.route('https://**/*',r=>r.abort());await page.goto('/');
  await page.getByLabel('Building type',{exact:true}).selectOption('small-office');
  await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
  await page.getByLabel('External office operating area',{exact:true}).fill('12');
  await expect(page.getByTestId('primary-status')).toHaveText('FAIL');
  await expect(page.getByTestId('design-comparison')).toContainText('312 m²');
  await page.getByLabel('External office operating area',{exact:true}).fill('');
  await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
  await page.getByLabel('External office operating area',{exact:true}).fill('0');
  await page.getByLabel('Floor-to-floor height (m)',{exact:true}).fill('2.999');
  await expect(page.getByTestId('primary-status')).toHaveText('FAIL');
  await page.getByLabel('Floor-to-floor height (m)',{exact:true}).fill('3');
  await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
  for(const type of ['detached-house','small-office','collective-residential','detached-house','small-office'])await page.getByLabel('Building type',{exact:true}).selectOption(type);
  await expect(page.getByTestId('measured-building-type')).toContainText('Small office');
  await expect(page.getByTestId('design-comparison')).toContainText('300 m²');
  await page.getByLabel('Design target GFA (m²)',{exact:true}).fill('301');
  await expect(page.getByTestId('primary-status')).toHaveText('FAIL');
});

test('new types preserve arbitrary edits, invalid geometry and WebGL fallback',async({page})=>{
  await page.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement,kind:string,...args:unknown[]){if(kind.includes('webgl'))return null;return Reflect.apply(original,this,[kind,...args]);} as typeof original;});
  await page.route('https://**/*',r=>r.abort());await page.goto('/');
  for(const use of ['detached-house','small-office']){
    await page.getByLabel('Building type',{exact:true}).selectOption(use);
    await page.getByLabel('Parcel coordinates in EPSG:32647').fill('667605,1531000\n667675,1531000\n667675,1531045\n667650,1531045\n667650,1531025\n667605,1531025');
    await page.getByRole('button',{name:'Apply coordinates'}).click();
    await page.getByLabel('Road frontage',{exact:true}).selectOption('0');
    await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
    await expect(page.getByLabel('Local projected map')).toBeVisible();
  }
  await page.getByLabel('Parcel coordinates in EPSG:32647').fill('667600,1531000\n667680,1531050\n667680,1531000\n667600,1531050');
  await page.getByRole('button',{name:'Apply coordinates'}).click();await expect(page.getByTestId('primary-status')).toHaveText('FAIL');
  await expect(page.getByTestId('design-comparison')).toContainText('Unavailable');
});

test('basemap failure, explicit retry, repeated interruption and online recovery',async({page,browserName})=>{
  let available=false,requests=0;
  const tile=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=256;const ctx=c.getContext('2d')!;ctx.fillStyle='#e9e9df';ctx.fillRect(0,0,256,256);return c.toDataURL('image/png').split(',')[1];}),'base64');
  await page.route('https://tile.openstreetmap.org/**',r=>{requests++;return available?r.fulfill({status:200,contentType:'image/png',body:tile}):r.abort('internetdisconnected');});
  await page.goto('/');
  // Raster event lifecycle uses controlled local PNG responses, never live tiles.
  await expect(page.locator('canvas.maplibregl-canvas, svg[aria-label="Local projected map"]').first()).toBeVisible();
  if(!await page.locator('canvas.maplibregl-canvas').count()){test.info().annotations.push({type:'renderer unavailable',description:`${browserName}: no raster lifecycle available`});await expect(page.getByLabel('Local projected map')).toBeVisible();return;}
  await expect(page.getByTestId('map')).toHaveAttribute('data-ready','true');await page.waitForTimeout(650); // Existing 500 ms initial fit; no network-idle wait during deliberate outages.
  await expect(page.getByRole('button',{name:'Retry basemap',exact:true})).toBeVisible();
  await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
  for(let i=0;i<3;i++){
    const before=requests;available=true;
    if(i===1)await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    else await page.getByRole('button',{name:'Retry basemap',exact:true}).click();
    await expect(page.getByRole('button',{name:'Retry basemap',exact:true})).toHaveCount(0);
    expect(requests).toBeGreaterThan(before);
    if(i<2){available=false;await page.evaluate(()=>window.dispatchEvent(new Event('online')));await expect(page.getByRole('button',{name:'Retry basemap',exact:true})).toBeVisible();}
  }
  await expect(page.locator('.offline-note').filter({hasText:'Basemap unavailable'})).toHaveCount(0);
});

test('a successful tile does not conceal a partial basemap outage',async({page})=>{
  const tile=Buffer.from(await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=256;return c.toDataURL('image/png').split(',')[1];}),'base64');
  let mixed=true,successes=0,failures=0;
  await page.route('https://tile.openstreetmap.org/**',r=>{if(mixed&&r.request().url().endsWith('/7777.png')){failures++;return r.abort();}if(mixed&&(successes+failures)%3===0){failures++;return r.abort();}successes++;return r.fulfill({status:200,contentType:'image/png',body:tile});});
  await page.goto('/');
  await expect(page.locator('canvas.maplibregl-canvas, svg[aria-label="Local projected map"]').first()).toBeVisible();
  if(!await page.locator('canvas.maplibregl-canvas').count()){await expect(page.getByLabel('Local projected map')).toBeVisible();return;}
  await expect(page.getByTestId('map')).toHaveAttribute('data-ready','true');await page.waitForTimeout(650);
  await expect(page.getByRole('button',{name:'Retry basemap',exact:true})).toBeVisible();
  await expect.poll(()=>successes).toBeGreaterThan(0);expect(failures).toBeGreaterThan(0);
  await expect(page.getByRole('button',{name:'Retry basemap',exact:true})).toBeVisible();
  mixed=false;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(page.getByRole('button',{name:'Retry basemap',exact:true})).toHaveCount(0);
  await page.getByLabel('Online basemap',{exact:true}).uncheck();await expect(page.locator('.offline-note')).toContainText('Local map mode');
  await page.getByLabel('Online basemap',{exact:true}).check();await expect(page.locator('.offline-note').filter({hasText:'Basemap unavailable'})).toHaveCount(0);
});
