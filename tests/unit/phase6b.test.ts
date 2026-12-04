import {describe,it,expect} from 'vitest';
import {SEED,type Point} from '../../frontend/src/domain/geometry';
import {DEFAULT_PROPOSAL,type ScenarioInput,type BuildingUse} from '../../frontend/src/domain/regulations/types';
import {evaluateFeasibility} from '../../frontend/src/domain/regulations/engine';
import {boundaryRequirements,roadSetback} from '../../frontend/src/domain/regulations/calculations';
import {USE_PROFILES,type SupportedUse} from '../../frontend/src/domain/regulations/profiles';
import {DEFAULT_DESIGN,evaluateWorkspace,type DesignSettings} from '../../frontend/src/domain/spatial/engine';
import {area,difference,intersect} from '../../frontend/src/domain/spatial/topology';

const scenario=(use:SupportedUse):ScenarioInput&{design:DesignSettings}=>{
  const p=USE_PROFILES[use];
  return {points:SEED,frontage:0,roadWidth:16,proposal:{...DEFAULT_PROPOSAL,use,gfa:p.targetGfa,operatingArea:use==='small-office'?300:null,externalOperatingArea:use==='small-office'?0:null,floorHeight:p.floorHeight},design:{...DEFAULT_DESIGN,targetGfa:p.targetGfa,aStoreys:p.aStoreys,bStoreys:p.bStoreys}};
};
const rule=(input:ScenarioInput,id:string)=>evaluateFeasibility(input).rules.find(r=>r.id===id)!;

describe('Phase 6B bounded building types',()=>{
  it.each(['collective-residential','detached-house','small-office'] as const)('%s uses identical measured geometry/accounting and retains uncertainty',use=>{
    const r=evaluateWorkspace(scenario(use));expect(r.spatial.alternatives).toHaveLength(2);
    for(const d of r.spatial.alternatives){
      expect(d.available).toBe(true);expect(d.targetMet).toBe(true);expect(d.report.overall).toBe('UNKNOWN');
      expect(d.gfa).toBeCloseTo(USE_PROFILES[use].targetGfa,3);
      expect(d.gfa).toBe(d.floors.reduce((sum,f)=>sum+area(f.geometry),0));
      expect(d.footprintArea+d.openArea+r.spatial.exclusionArea).toBeCloseTo(4000,6);
      expect(area(difference(d.footprint,d.envelope))).toBeLessThan(0.001);
      expect(area(intersect(d.footprint,r.spatial.exclusions))).toBeLessThan(0.001);
      expect(area(difference(d.planting,d.open))).toBeLessThan(0.001);
      for(const id of ['access-evidence','other-controls','spatial-context'])expect(d.report.rules.find(r=>r.id===id)?.status).toBe('UNKNOWN');
      expect(d.report.rules.find(r=>r.id==='retail-overlay')?.status).toBe('NOT APPLICABLE');
      if(use!=='collective-residential')expect(d.report.rules.find(r=>r.id==='type-layout')?.status).toBe('UNKNOWN');
    }
    expect(r.spatial.alternatives[0].footprintArea).toBeGreaterThan(r.spatial.alternatives[1].footprintArea);
  });
  it('office keeps operating area separate and never silently applies a larger-office exception',()=>{
    const input=scenario('small-office');
    for(const [value,status] of [[299.999,'PASS'],[300,'PASS'],[300.001,'UNKNOWN'],[null,'UNKNOWN']] as const){input.proposal.operatingArea=value;expect(rule(input,'use').status).toBe(status);}
    input.proposal.externalOperatingArea=12;
    for(const d of evaluateWorkspace(input).spatial.alternatives){expect(d.operatingArea).toBeCloseTo(d.gfa+12,8);expect(d.report.rules.find(r=>r.id==='type-scope')?.status).toBe('FAIL');expect(d.report.overall).toBe('FAIL');expect(d.report.rules.find(r=>r.id==='office-area-evidence')?.status).toBe('UNKNOWN');}
    input.proposal.externalOperatingArea=null;
    for(const d of evaluateWorkspace(input).spatial.alternatives){expect(d.operatingArea).toBeNull();expect(d.report.rules.find(r=>r.id==='use')?.status).toBe('UNKNOWN');}
  });
  it('house 300 m² bound is a model scope, not an invented planning prohibition',()=>{
    const i=scenario('detached-house');
    for(const [gfa,status] of [[299.999,'PASS'],[300,'PASS'],[300.001,'FAIL']] as const){i.proposal.gfa=gfa;expect(rule(i,'type-scope').status).toBe(status);expect(rule(i,'use').status).toBe('PASS');}
    expect(boundaryRequirements(9,2,false,false,true)).toEqual({around:0,opening:2,large:false});
    expect(boundaryRequirements(9.001,2,false,false,true).opening).toBe(3);
    i.proposal.sideOpenings='none';expect(rule(i,'side-setback').status).toBe('UNKNOWN');
  });
  it('uses 10% office site and floor minima rather than residential denominators',()=>{
    const i=scenario('small-office');i.proposal.largestFloorArea=100;i.proposal.openSpace=400;
    expect(rule(i,'office-open').required).toBe(400);expect(rule(i,'office-open').status).toBe('PASS');
    expect(rule(i,'national-open').required).toBe(10);expect(rule(i,'residential-open').status).toBe('NOT APPLICABLE');
    expect(rule(i,'combined-open').required).toBe(400);
    i.proposal.openSpace=399.999;expect(rule(i,'office-open').status).toBe('FAIL');
    i.proposal.use='detached-house';expect(rule(i,'residential-open').required).toBe(1200);
  });
  it('verifies floor-to-floor thresholds, narrower road branches and invalid declarations',()=>{
    for(const [use,min] of [['detached-house',2.6],['small-office',3]] as const){
      const i=scenario(use);i.proposal.floorHeight=min;expect(rule(i,'floor-height').status).toBe('PASS');i.proposal.floorHeight=min-0.001;expect(rule(i,'floor-height').status).toBe('FAIL');i.proposal.floorHeight=null;expect(rule(i,'floor-height').status).toBe('UNKNOWN');
      i.proposal.externalOperatingArea=NaN;expect(rule(i,'inputs').status).toBe('FAIL');
    }
    expect(roadSetback(8,1,3.2,300).fromBoundary).toBe(0);
    expect(roadSetback(8,1,3.2,300,true).fromBoundary).toBe(2);
    expect(roadSetback(16,2,6.4,300,true).fromBoundary).toBe(1.6);
  });
  it.each(['detached-house','small-office'] as const)('%s arbitrary edits, invalid geometry and empty designs remain safe',use=>{
    const i=scenario(use);
    const shapes:Point[][]=[SEED,[[667605,1531000],[667675,1531000],[667675,1531045],[667650,1531045],[667650,1531025],[667605,1531025]],[[667630,1531010],[667632,1531010],[667632,1531040],[667630,1531040]]];
    for(const points of shapes){const r=evaluateWorkspace({...i,points});for(const d of r.spatial.alternatives){expect(area(difference(d.footprint,d.envelope))).toBeLessThan(0.001);if(!d.available){expect(d.height).toBeNull();expect(d.storeys).toBe(0);expect(d.report.overall).toBe('FAIL');}}}
    expect(evaluateWorkspace({...i,points:[SEED[0],SEED[2],SEED[1],SEED[3]]}).spatial.alternatives).toEqual([]);
    expect(evaluateWorkspace({...i,proposal:{...i.proposal,use:'unsupported' as BuildingUse}}).spatial.alternatives).toEqual([]);
  });
  it.each(['detached-house','small-office'] as const)('%s remains synchronized at 200 and 500 vertices and changed frontages',use=>{
    const i=scenario(use);
    for(const n of [200,500]){
      const points:Point[]=Array.from({length:n},(_,k)=>{const t=2*Math.PI*k/n;return [667640+38*Math.cos(t),1531025+23*Math.sin(t)];});
      const r=evaluateWorkspace({...i,points,frontage:Math.floor(n/4),roadWidth:8});
      expect(r.geometry.valid).toBe(true);
      for(const d of r.spatial.alternatives){expect(d.gfa).toBeCloseTo(300,2);expect(d.report.overall).toBe('UNKNOWN');expect(area(difference(d.footprint,d.envelope))).toBeLessThan(0.001);expect(d.footprintArea+d.openArea+r.spatial.exclusionArea).toBeCloseTo(r.spatial.siteArea,4);}
    }
  });
});
