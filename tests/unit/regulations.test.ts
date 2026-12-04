import { describe,expect,it } from 'vitest';
import { SEED } from '../../frontend/src/domain/geometry';
import { evaluateFeasibility } from '../../frontend/src/domain/regulations/engine';
import { aggregate, classify, roadSetback } from '../../frontend/src/domain/regulations/calculations';
import { DEFAULT_PROPOSAL, type Proposal, type ScenarioInput } from '../../frontend/src/domain/regulations/types';

const evaluate=(proposal:Partial<Proposal>={},changes:Partial<ScenarioInput>={})=>evaluateFeasibility({points:SEED,frontage:0,roadWidth:16,proposal:{...DEFAULT_PROPOSAL,...proposal},...changes});
const rule=(id:string,proposal:Partial<Proposal>={},changes:Partial<ScenarioInput>={})=>evaluate(proposal,changes).rules.find(r=>r.id===id)!;

describe('verified denominators and controlling requirements',()=>{
  it('independently reproduces the approved seed arithmetic',()=>{
    expect(evaluate().metrics).toEqual({maxGfa:16000,osrOpen:225,residentialOpen:1200,combinedOpen:1200,plantingRequired:600});
    expect(rule('far').status).toBe('PASS');
    expect(rule('osr').status).toBe('PASS');
    expect(rule('residential-open').status).toBe('PASS');
    expect(evaluate().overall).toBe('UNKNOWN');
  });
  it.each([[16000,'PASS'],[16000.01,'FAIL']])('FAR exact upper boundary %s', (gfa,status)=>expect(rule('far',{gfa:Number(gfa)}).status).toBe(status));
  it.each([[225,'PASS'],[224.99,'FAIL']])('OSR exact lower boundary %s',(openSpace,status)=>expect(rule('osr',{openSpace:Number(openSpace)}).status).toBe(status));
  it.each([[1200,'PASS'],[1199.99,'FAIL']])('BMA residential exact lower boundary %s',(openSpace,status)=>expect(rule('residential-open',{openSpace:Number(openSpace)}).status).toBe(status));
  it('retains both national largest-floor and BMA site-area denominators',()=>{
    expect(rule('national-open',{openSpace:300}).status).toBe('PASS');
    expect(rule('residential-open',{openSpace:300}).status).toBe('FAIL');
    expect(rule('combined-open',{openSpace:300}).status).toBe('FAIL');
    expect(evaluate({openSpace:300,plantingArea:150}).overall).toBe('FAIL');
  });
  it('uses actual declared open space as the planting denominator',()=>{
    expect(rule('planting',{openSpace:2000,plantingArea:1000}).status).toBe('PASS');
    expect(rule('planting',{openSpace:2000,plantingArea:600}).status).toBe('FAIL');
    expect(rule('planting',{plantingArea:599.99}).status).toBe('FAIL');
  });
  it('updates site-based thresholds from actual irregular geometry',()=>{
    const points:ScenarioInput['points']=[[667600,1531000],[667680,1531000],[667680,1531025],[667640,1531025],[667640,1531050],[667600,1531050]];
    const r=evaluate({}, {points});
    expect(r.metrics.maxGfa).toBe(12000);expect(r.metrics.residentialOpen).toBe(900);expect(r.metrics.osrOpen).toBe(225);
  });
});

describe('classification and permitted-use thresholds are distinct',()=>{
  it.each([[2000,14.99,false],[2000.01,10,true],[1000,15,false],[1000.01,15,true],[1000.01,14.99,false]])('large-building threshold %s / %s',(gfa,height,large)=>expect(classify(gfa as number,height as number).large).toBe(large));
  it('starts high-rise at 23 m and extra-large at 10,000 m²',()=>{
    expect(classify(9999.99,22.99)).toEqual({large:true,extraLarge:false,highRise:false});
    expect(classify(10000,23)).toEqual({large:true,extraLarge:true,highRise:true});
  });
  it('does not prohibit exactly 10,000 m² solely under plan clause 12(11)',()=>{
    expect(rule('use',{gfa:10000}).status).toBe('PASS');
    expect(rule('high-access',{gfa:10000}).status).toBe('UNKNOWN');
    expect(rule('use',{gfa:10000.01}).status).toBe('UNKNOWN');
  });
  it('fails the >10,000 m² use when all modelled exceptions are ruled out',()=>{
    expect(rule('use',{gfa:10001,platformBoundaryDistance:500.01,publicLowIncomeProject:false}).status).toBe('FAIL');
    expect(rule('use',{gfa:10001,platformBoundaryDistance:500}).status).toBe('PASS');
  });
  it('does not replace clause 36 connectivity with a frontage width alone',()=>{
    expect(rule('use',{gfa:11000,platformBoundaryDistance:600,continuousRoadWidth:null,connectingRoadWidth:null},{roadWidth:30}).status).toBe('UNKNOWN');
    const complete={gfa:11000,platformBoundaryDistance:600,continuousRoadWidth:30,connectingRoadWidth:30,secondConnectingRoadWidth:16,distanceToQualifyingRoad:500};
    expect(rule('use',complete,{roadWidth:30}).status).toBe('PASS');
    expect(rule('use',{...complete,secondConnectingRoadWidth:15.99},{roadWidth:30}).status).toBe('FAIL');
  });
  it('does not trust a boolean claiming public low-income exception',()=>{
    expect(rule('use',{gfa:11000,platformBoundaryDistance:600,publicLowIncomeProject:true}).status).toBe('UNKNOWN');
  });
  it('never asserts permission for an unsupported use or multiple buildings',()=>{
    expect(rule('use',{use:'unsupported'}).status).toBe('UNKNOWN');
    expect(rule('classification',{buildingCount:2}).status).toBe('UNKNOWN');
  });
});

describe('setbacks and height',()=>{
  it.each([[2,5],[6,3],[9.999,1.0005],[10,1],[20,2],[20.001,2]])('correct road reference at width %s',(width,expected)=>expect(roadSetback(width,4,12,3000).fromBoundary).toBeCloseTo(expected,6));
  it('does not use the BMA small-residential exception to waive MR55',()=>expect(roadSetback(16,3,9,900).fromBoundary).toBe(1.6));
  it('combines road and all-around constraints instead of picking the weaker one',()=>{
    expect(rule('road-setback',{height:16,frontClearance:1.6}).required).toBe(2);
    expect(rule('road-setback',{height:16,frontClearance:1.6}).status).toBe('FAIL');
  });
  it('checks BMA storey threshold even below national height threshold',()=>{
    expect(rule('side-setback',{height:9,storeys:2,sideClearance:2}).status).toBe('PASS');
    expect(rule('side-setback',{height:9,storeys:3,sideClearance:2}).status).toBe('FAIL');
    expect(rule('rear-setback',{height:9,storeys:3,rearClearance:2}).required).toBe(3);
  });
  it('preserves unknown opening and reduced solid-wall conditions',()=>{
    expect(rule('side-setback',{sideOpenings:'unknown'}).status).toBe('UNKNOWN');
    expect(rule('side-setback',{height:12,sideOpenings:'none',sideClearance:1}).status).toBe('UNKNOWN');
    expect(rule('side-setback',{height:12,sideOpenings:'none',sideClearance:1,solidWallParapet:true}).status).toBe('PASS');
    expect(rule('side-setback',{height:12,sideOpenings:'none',sideClearance:1,solidWallParapet:false}).status).toBe('FAIL');
    expect(rule('side-setback',{height:12,sideOpenings:'unknown',sideClearance:0.99}).status).toBe('FAIL');
    expect(rule('side-setback',{height:16,sideOpenings:'none',sideClearance:2,solidWallParapet:true}).status).toBe('UNKNOWN');
  });
  it('applies 6 m boundary clearance at high-rise threshold, not 3 m',()=>{
    expect(rule('rear-setback',{height:22.99}).required).toBe(3);
    expect(rule('rear-setback',{height:23}).required).toBe(6);
    expect(rule('road-setback',{height:23}).required).toBe(6);
  });
  it('uses opposite-road boundary distance, including front clearance',()=>{
    expect(rule('height',{height:38,frontClearance:3}).status).toBe('PASS');
    expect(rule('height',{height:38.001,frontClearance:3}).status).toBe('FAIL');
    expect(rule('height',{frontClearance:null}).status).toBe('UNKNOWN');
    expect(rule('height',{}, {frontage:null}).status).toBe('UNKNOWN');
    expect(rule('height',{roof:'pitched'}).status).toBe('UNKNOWN');
  });
});

describe('conditional larger-building access',()=>{
  const access={height:23,fireAccessWidth:12,fireRouteClear:true,continuousRoadWidth:10,connectingRoadWidth:10};
  it('passes numeric access at exact 10 m / 12 m thresholds, but never certifies legal access',()=>{
    expect(rule('high-access',access,{roadWidth:10}).status).toBe('PASS');
    expect(rule('access-evidence',access,{roadWidth:10}).status).toBe('UNKNOWN');
    expect(evaluate(access,{roadWidth:10}).overall).not.toBe('PASS');
    expect(rule('high-access',{...access,fireAccessWidth:11.99},{roadWidth:10}).status).toBe('FAIL');
  });
  it('switches ROW requirement only above 30,000 m²',()=>{
    expect(rule('high-access',{...access,gfa:30000},{roadWidth:10}).status).toBe('PASS');
    expect(rule('high-access',{...access,gfa:30000.01},{roadWidth:10}).status).toBe('FAIL');
    expect(rule('high-access',{...access,gfa:30000.01,continuousRoadWidth:18,connectingRoadWidth:18},{roadWidth:18}).status).toBe('PASS');
  });
  it('leaves fire-ring geometry unresolved despite scalar access success',()=>expect(rule('fire-ring',access).status).toBe('UNKNOWN'));
  it('treats a known zero-width route as a failure, not missing evidence',()=>expect(rule('high-access',{...access,fireAccessWidth:0}).status).toBe('FAIL'));
});

describe('evidence, missing values and invalid inputs',()=>{
  it('detects the seed road conflict without certifying legal road boundaries',()=>{
    const report=evaluate();expect(report.geometry.roadConflicts!.length).toBeGreaterThan(0);
    expect(report.geometry.roadConflicts!.every(r=>r.id.startsWith('way/'))).toBe(true);
    expect(rule('mapped-roads').status).toBe('UNKNOWN');
  });
  it('keeps residential and retail applicability separate',()=>{
    expect(rule('retail-overlay').status).toBe('NOT APPLICABLE');
    expect(rule('retail-overlay',{use:'unsupported'}).status).toBe('UNKNOWN');
  });
  it('does not coerce missing open space or GFA to zero',()=>{
    expect(rule('osr',{openSpace:null}).status).toBe('UNKNOWN');
    expect(rule('far',{gfa:null}).status).toBe('UNKNOWN');
    expect(evaluate({gfa:null}).overall).toBe('UNKNOWN');
  });
  it.each([{gfa:-1},{height:NaN},{storeys:2.5},{plantingArea:1300},{openSpace:4001},{largestFloorArea:3000,openSpace:1200},{gfa:5000,largestFloorArea:1000,storeys:4}])('rejects invalid/inconsistent scenario %j', proposal=>expect(rule('inputs',proposal).status).toBe('FAIL'));
  it('does not calculate site entitlements from invalid geometry',()=>{
    const r=evaluate({}, {points:[SEED[0],SEED[2],SEED[1],SEED[3]]});
    expect(r.overall).toBe('FAIL');expect(r.metrics.maxGfa).toBeNull();expect(r.rules.find(x=>x.id==='far')!.status).toBe('UNKNOWN');
  });
  it('provides sources, methods, assumptions and evidence status for every rule',()=>{
    for(const r of evaluate().rules){expect(r.sources.length).toBeGreaterThan(0);expect(r.calculation).toBeTruthy();expect(r.assumptions.length).toBeGreaterThan(0);expect(r.explanation).toBeTruthy();expect(r.applicability).toBeTruthy();for(const s of r.sources){expect(s.clause).toBeTruthy();expect(s.commencement).toBeTruthy();expect(s.thaiExcerpt).toBeTruthy();}}
  });
  it('FAIL dominates UNKNOWN; UNKNOWN dominates PASS regardless of order',()=>{
    expect(aggregate(['PASS','UNKNOWN'])).toBe('UNKNOWN');expect(aggregate(['UNKNOWN','PASS'])).toBe('UNKNOWN');
    expect(aggregate(['PASS','UNKNOWN','FAIL'])).toBe('FAIL');expect(aggregate(['NOT APPLICABLE'])).toBe('NOT APPLICABLE');
    expect(aggregate(['PASS','NOT APPLICABLE'])).toBe('PASS');
  });
});
