import {test,expect} from '@playwright/test';

test.beforeEach(async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>{if(/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png due to access control checks\.$/.test(e.message)){test.info().annotations.push({type:'expected-offline-tile-diagnostic',description:'WebKit reports the deliberately aborted OSM raster request as an access-control diagnostic; unrelated page exceptions still fail.'});}else errors.push(e.message);});(page as typeof page&{appErrors:string[]}).appErrors=errors;
  await page.route('https://**/*',r=>r.abort());await page.goto('/');await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
});
test.afterEach(async({page})=>expect((page as typeof page&{appErrors:string[]}).appErrors).toEqual([]));
test('measured results lead the workflow; reference is collapsed and independent',async({page})=>{
  await expect(page.getByRole('navigation',{name:'Project progress'}).getByRole('link')).toHaveCount(3);
  await expect(page.locator('.reference-scenario')).not.toHaveAttribute('open');
  await page.getByLabel('Design B storeys',{exact:true}).fill('7');
  await expect(page.getByTestId('primary-status')).toHaveText('FAIL');
  await expect(page.getByTestId('design-comparison')).toContainText('No building generated');
  await expect(page.getByTestId('design-comparison')).toContainText('UNKNOWN — no generated building');
  await page.getByText('Phase 3 declared-input reference calculator',{exact:false}).click();
  await page.getByLabel('Hypothetical GFA',{exact:true}).fill('-1');
  await expect(page.getByTestId('overall-status')).toHaveText('FAIL');
  await page.getByLabel('Design B storeys',{exact:true}).fill('5');
  await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
  await expect(page.getByTestId('overall-status')).toHaveText('FAIL');
});
test('lazy 3D, orbit controls, conservative fallback and bounded geometry resources',async({page,browserName})=>{
  const initial=await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>r.name));
  expect(initial.filter(n=>/SpatialLayer|\/three(?:\.js|\.)/.test(n))).toEqual([]);
  const controls=page.getByRole('group',{name:'3D map controls'});
  await controls.getByRole('button',{name:'Envelope',exact:true}).click();
  const canvas=page.locator('canvas.maplibregl-canvas');
  if(!await canvas.count()){
    await expect(page.getByLabel('Local projected map')).toBeVisible();test.info().annotations.push({type:'3D unavailable',description:`${browserName}: engine/SVG fallback verified; renderer not asserted`});return;
  }
  await expect(canvas).toHaveAttribute('data-three-frames',/\d+/);
  await page.getByLabel('Show conservative full-height prism',{exact:false}).check();
  await expect(page.locator('.massing-label')).toContainText('conservative prism');
  await controls.getByRole('button',{name:'Design A',exact:true}).click();
  await expect(page.locator('.massing-label')).toContainText('3,000 m² GFA');
  await expect(canvas).toHaveAttribute('data-three-view','A');
  await expect(canvas).toHaveAttribute('data-three-geometries',/[1-9]\d*/);
  await page.getByLabel('Design target GFA (m²)',{exact:true}).fill('3600');
  await expect(page.getByTestId('design-comparison')).toContainText('3,600 m²');
  await expect.poll(async()=>Number(await canvas.getAttribute('data-three-gfa'))).toBeCloseTo(3600,1);
  await expect(canvas).toHaveAttribute('data-three-storeys','3');
  await expect(canvas).toHaveAttribute('data-three-site-area','4000');
  const initialGeometries=Number(await canvas.getAttribute('data-three-geometries'));
  for(let i=0;i<6;i++){
    await controls.getByRole('button',{name:'2D',exact:true}).click();await expect(canvas).toHaveAttribute('data-three-geometries','0');
    await controls.getByRole('button',{name:'Design A',exact:true}).click();await expect(canvas).toHaveAttribute('data-three-geometries',String(initialGeometries));
  }
  await page.getByLabel('Design target GFA (m²)',{exact:true}).fill('3000');
  await expect.poll(async()=>Number(await canvas.getAttribute('data-three-gfa'))).toBeCloseTo(3000,1);
  if(browserName==='chromium')await page.locator('.map-panel').screenshot({path:'test-results/review/regression/phase-5-surroundings.png'});
  await controls.getByRole('button',{name:'Envelope',exact:true}).click();
  await page.getByLabel('Show conservative full-height prism',{exact:false}).uncheck();
  await page.getByLabel('Hypothetical road width',{exact:true}).fill('4');
  await expect(page.locator('.massing-label')).toContainText('stepped');
  if(browserName==='chromium')await page.locator('.map-panel').screenshot({path:'test-results/review/regression/phase-5-stepped-envelope.png'});
});
test('200/500-vertex geometry, frontage changes and rapid targets stay synchronized',async({page})=>{
  for(const n of [200,500]){
    const points=Array.from({length:n},(_,i)=>{const t=i/n*2*Math.PI;return `${667640+38*Math.cos(t)},${1531025+23*Math.sin(t)}`;}).join('\n');
    await page.getByLabel('Parcel coordinates in EPSG:32647').fill(points);await page.getByRole('button',{name:'Apply coordinates'}).click();
    await expect(page.getByTestId('primary-status')).toHaveText('UNAVAILABLE');
    await page.getByLabel('Road frontage',{exact:true}).selectOption('0');
    await expect(page.getByTestId('design-A-status')).toContainText('UNKNOWN');
    for(const target of ['1800','2100','2400'])await page.getByLabel('Design target GFA (m²)',{exact:true}).fill(target);
    await expect(page.getByTestId('design-comparison')).toContainText('2,400 m²');
  }
  await page.getByLabel('Hypothetical road width',{exact:true}).fill('4');
  await expect(page.getByTestId('design-A-status')).toContainText(/UNKNOWN|FAIL/);
  await page.getByLabel('Planting share of modeled open space',{exact:true}).fill('0');
  await expect(page.getByTestId('primary-status')).toHaveText('FAIL');
});
test('remote-service outage and WebGL failure preserve usable measured plans',async({page})=>{
  await page.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement,kind:string,...args:unknown[]){if(kind.includes('webgl'))return null;return Reflect.apply(original,this,[kind,...args]);} as typeof original;
  });
  await page.reload();await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
  await expect(page.getByLabel('Local projected map')).toBeVisible();
  await page.getByLabel('Design target GFA (m²)',{exact:true}).fill('2400');
  await expect(page.getByTestId('design-comparison')).toContainText('2,400 m²');
});
test('worker failure uses the identical lazy fallback evaluator',async({page})=>{
  await page.addInitScript(()=>{window.Worker=class{constructor(){throw new Error('Worker unavailable for test');}} as unknown as typeof Worker;});
  await page.reload();await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
  await page.getByLabel('Design target GFA (m²)',{exact:true}).fill('2100');
  await expect(page.getByTestId('design-comparison')).toContainText('2,100 m²');
});
test('scenario-only recalculation retains known parcel validity but clears obsolete designs',async({page})=>{
  await page.addInitScript(()=>{
    const NativeWorker=window.Worker;
    window.Worker=class extends NativeWorker{
      set onmessage(listener:((this:Worker,event:MessageEvent)=>unknown)|null){
        super.onmessage=listener?function(event){if(event.data?.result?.spatial){setTimeout(()=>listener.call(this,event),350);setTimeout(()=>listener.call(this,event),450);}else listener.call(this,event);}:null;
      }
    };
  });
  await page.reload();await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
  await page.getByLabel('Design target GFA (m²)',{exact:true}).fill('2400');
  await expect(page.getByTestId('primary-status')).toHaveText('CALCULATING');
  await expect(page.getByTestId('site-area')).toContainText('4,000.0');
  await expect(page.getByText('Geometry valid · zoning UNKNOWN')).toBeVisible();
  await expect(page.getByTestId('design-comparison')).toHaveCount(0);
  await expect(page.getByTestId('design-comparison')).toContainText('2,400 m²');
});
