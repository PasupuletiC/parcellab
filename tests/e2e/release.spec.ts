import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';

test('actual zoning and containment remain UNKNOWN through all scenario changes',async({page})=>{
  await page.route('https://**/*',r=>r.abort());await page.goto('/');
  await expect(page.getByTestId('geographic-zoning')).toHaveText('UNKNOWN');await expect(page.getByTestId('geographic-containment')).toHaveText('UNKNOWN');
  await expect(page.getByRole('button',{name:'ย.5-10 zone',exact:true})).toHaveCount(0);
  await expect(page.getByText('BMA zoning boundary',{exact:true})).toHaveCount(0);
  await page.locator('.reference-scenario > summary').click();
  for(const type of ['detached-house','small-office','collective-residential']){
    await page.getByLabel('Building type',{exact:true}).selectOption(type);
    await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
    for(const id of ['zoning-evidence','containment-evidence'])await expect(page.getByTestId(`rule-${id}`).locator('.rule-status')).toHaveText('UNKNOWN');
    const design=page.getByTestId('design-A');await design.getByText('Design A regulation checklist',{exact:false}).click();
    for(const id of ['zoning-evidence','containment-evidence'])await expect(page.getByTestId(`design-A-rule-${id}`).locator('.rule-status')).toHaveText('UNKNOWN');
  }
  // Independently specified rectangle, not a sample of any real zoning boundary.
  await page.getByLabel('Parcel coordinates in EPSG:32647').fill('400000,1500000\n400080,1500000\n400080,1500050\n400000,1500050');await page.getByRole('button',{name:'Apply coordinates'}).click();
  await expect(page.getByTestId('site-area')).toContainText('4,000.0');await page.getByLabel('Road frontage',{exact:true}).selectOption('0');
  await expect(page.getByTestId('geographic-zoning')).toHaveText('UNKNOWN');await expect(page.getByTestId('geographic-containment')).toHaveText('UNKNOWN');await expect(page.getByTestId('primary-status')).toHaveText('UNKNOWN');
});

test('static production package exposes licence texts and attributed OSM extracts',async({page,request})=>{
  await page.route('https://**/*',r=>r.abort());await page.goto('/');
  await expect(page.getByRole('link',{name:'Licences & attribution'})).toHaveAttribute('href','./attribution.html');
  const attribution=await request.get('/attribution.html');expect(attribution.status()).toBe(200);expect(await attribution.text()).toContain('OpenStreetMap contributors');
  const response=await request.get('/licenses/package-manifest.json');expect(response.status()).toBe(200);const manifest=await response.json();
  for(const item of manifest.files){const r=await request.get('/'+item.path.replace(/^dist\//,''));expect(r.status(),item.path).toBe(200);expect(createHash('sha256').update(await r.body()).digest('hex'),item.path).toBe(item.sha256);}
  const approval=await (await request.get('/licenses/release-approval.json')).json();expect(approval.publicationAuthorised).toBe(true);expect(approval.mitGrantApproved).toBe(true);expect(approval.deploymentAuthorised).toBe(true);expect(approval.assessmentTermsReviewedAndCompatible).toBe(false);expect(approval.assessmentTermsUnavailableAcknowledged).toBe(true);expect(approval.publicationWithUnverifiedAssessmentTermsExplicitlyApproved).toBe(true);
  const licence=await request.get('/licenses/ORIGINAL-SOURCE-LICENSE.txt');expect(licence.status()).toBe(200);expect(await licence.text()).toContain('Copyright (c) 2026 Pasupuleti Charan Kumar');expect(await licence.text()).toContain('MIT License');expect(await attribution.text()).toContain('Original ParcelLab source: MIT licence');expect(await attribution.text()).not.toContain('pending ownership');
});
