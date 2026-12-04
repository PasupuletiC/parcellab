import { describe,it,expect } from 'vitest';
import { SEED, roadPoints, type Point } from '../../frontend/src/domain/geometry';
import { DEFAULT_PROPOSAL } from '../../frontend/src/domain/regulations/types';
import { DEFAULT_DESIGN, evaluateSpatial, roadHeightClip, setbackSurface } from '../../frontend/src/domain/spatial/engine';
import { area, difference, intersect, polygon, union, type Surface } from '../../frontend/src/domain/spatial/topology';
import { contextBuildings, contextHeight } from '../../frontend/src/domain/spatial/context';

const input={points:SEED,frontage:0,roadWidth:16,proposal:{...DEFAULT_PROPOSAL}};
describe('canonical spatial accounting',()=>{
  it('measures every floor, union projection, clearances and planting; retains unknown gates',()=>{
    const r=evaluateSpatial(input);
    expect(r.issues).toEqual([]);expect(r.alternatives).toHaveLength(2);
    const [a,b]=r.alternatives;
    for(const d of r.alternatives){
      expect(d.available).toBe(true);expect(d.report.overall).toBe('UNKNOWN');
      expect(d.report.rules.filter(r=>r.status==='FAIL')).toEqual([]);
      expect(d.gfa).toBeCloseTo(d.floors.reduce((n,f)=>n+area(f.geometry),0),6);
      expect(d.gfa).toBeCloseTo(3000,2);
      expect(d.footprintArea).toBeCloseTo(area(d.floors.reduce((u,f)=>union(u,f.geometry),{type:'MultiPolygon',coordinates:[]} as Surface)),5);
      expect(d.footprintArea+d.openArea+r.exclusionArea).toBeCloseTo(4000,5);
      expect(area(difference(d.planting,d.open))).toBeLessThan(0.001);
      expect(area(intersect(d.footprint,r.exclusions))).toBeLessThan(0.001);
      expect(d.plantingArea).toBeCloseTo(d.openArea*0.6,3);
      expect(d.front).toBeGreaterThanOrEqual(1.6-1e-7);expect(d.side).toBeGreaterThanOrEqual(3-1e-7);expect(d.rear).toBeGreaterThanOrEqual(3-1e-7);
      expect(d.report.rules.find(r=>r.id==='building-geometry')?.status).toBe('PASS');
      expect(d.report.rules.find(r=>r.id==='access-evidence')?.status).toBe('UNKNOWN');
      expect(d.report.rules.find(r=>r.id==='retail-overlay')?.status).toBe('NOT APPLICABLE');
    }
    expect(a.footprintArea).toBeGreaterThan(b.footprintArea);expect(a.height!).toBeLessThan(b.height!);
    console.log('SEED_MEASURED',JSON.stringify(r.alternatives.map(d=>({id:d.id,gfa:d.gfa,floor:d.largestFloor,footprint:d.footprintArea,open:d.openArea,planting:d.plantingArea,height:d.height,storeys:d.storeys,front:d.front,side:d.side,rear:d.rear,counts:d.report.counts,issues:d.issues}))),r.exclusionArea,r.components);
  });
  it('preserves disconnected setback components and interior holes',()=>{
    const dumbbell=polygon([[0,0],[10,0],[10,4],[20,4],[20,0],[30,0],[30,10],[20,10],[20,6],[10,6],[10,10],[0,10]]);
    const inset=setbackSurface(dumbbell,0,2,2);
    expect(inset.coordinates.length).toBe(2);
    const hole:Surface={type:'MultiPolygon',coordinates:[[[[0,0],[50,0],[50,50],[0,50],[0,0]],[[20,20],[20,30],[30,30],[30,20],[20,20]]]]};
    const withHole=setbackSurface(hole,0,3,3);
    expect(withHole.coordinates[0].length).toBe(2);expect(area(withHole)).toBeLessThan(area(hole));
    expect(area(difference(withHole,hole))).toBe(0);
  });
  it('uses the actual selected-road height half-plane at the exact limit',()=>{
    const p:Point[]=[[0,0],[40,0],[40,40],[0,40]];
    expect(area(roadHeightClip(polygon(p),p,0,2,20))).toBeCloseTo(40*32,5);
    expect(area(roadHeightClip(polygon(p),p,0,2,4))).toBeCloseTo(1600,5);
    expect(area(roadHeightClip(polygon(p),p,0,2,100))).toBe(0);
  });
  it('keeps irregular and concave valid parcels spatially inside; handles empty and invalid inputs',()=>{
    const concave:Point[]=[[667600,1531000],[667680,1531000],[667680,1531050],[667650,1531050],[667650,1531025],[667630,1531025],[667630,1531050],[667600,1531050]];
    const r=evaluateSpatial({...input,points:concave});
    expect(r.alternatives.length).toBe(2);
    for(const d of r.alternatives)expect(area(difference(d.footprint,polygon(concave)))).toBeLessThan(0.001);
    const reentrant=evaluateSpatial({...input,points:concave,frontage:3,roadWidth:30});
    const roadOverlap=intersect(polygon(concave),polygon(roadPoints(concave,3,30)));
    expect(area(roadOverlap)).toBeGreaterThan(0);
    expect(area(difference(roadOverlap,reentrant.exclusions))).toBeLessThan(0.001);
    for(const d of reentrant.alternatives)expect(area(intersect(d.footprint,roadOverlap))).toBeLessThan(0.001);
    const tiny:Point[]=[[667600,1531000],[667602,1531000],[667602,1531002],[667600,1531002]];
    const e=evaluateSpatial({...input,points:tiny});expect(area(e.envelope)).toBe(0);expect(e.alternatives.every(d=>!d.available&&d.report.overall==='FAIL')).toBe(true);
    expect(evaluateSpatial({...input,points:[SEED[0],SEED[2],SEED[1],SEED[3]]}).alternatives).toEqual([]);
    expect(evaluateSpatial({...input,frontage:null}).alternatives).toEqual([]);
    expect(evaluateSpatial(input,{...DEFAULT_DESIGN,floorHeight:NaN}).alternatives).toEqual([]);
    expect(evaluateSpatial(input,{...DEFAULT_DESIGN,bStoreys:3}).issues.join(' ')).toContain('Design A must have fewer storeys');
  });
  it('does not silently clamp invalid heights or pass missing/failed geometry',()=>{
    const r=evaluateSpatial(input,{...DEFAULT_DESIGN,bStoreys:7});
    expect(r.alternatives[1].available).toBe(false);
    expect(r.alternatives[1].report.rules.find(r=>r.id==='scenario-cap')?.status).toBe('FAIL');
    expect(r.alternatives[1].report.overall).toBe('FAIL');
  });
  it('recalculates classification independently around the exact large-building threshold',()=>{
    const at=evaluateSpatial(input,{...DEFAULT_DESIGN,targetGfa:2000,aStoreys:2});
    // B is 16 m high: >1,000 m² is large despite A at <=2,000 m².
    expect(at.alternatives[0].report.classification.large).toBe(false);
    expect(at.alternatives[1].report.classification.large).toBe(true);
    const above=evaluateSpatial(input,{...DEFAULT_DESIGN,targetGfa:2000.1,aStoreys:2});
    expect(above.alternatives[0].report.classification.large).toBe(true);
  });
  it('contains only real cached buildings and discloses every height assumption',()=>{
    expect(contextBuildings).toHaveLength(134);expect(contextBuildings.every(c=>c.id.startsWith('way/'))).toBe(true);
    expect(contextHeight({height:'12.5 m'})).toMatchObject({height:12.5,recorded:true});
    expect(contextHeight({'building:levels':'4'})).toMatchObject({height:12,recorded:false});
    expect(contextHeight({height:'unknown'})).toMatchObject({height:6,recorded:false});
  });
  it('finishes a 96-vertex ordinary editing case without dropping topology',()=>{
    const points:Point[]=Array.from({length:96},(_,i)=>{const t=i/96*Math.PI*2;return [667640+38*Math.cos(t),1531025+23*Math.sin(t)];});
    const start=performance.now();
    const result=evaluateSpatial({...input,points});
    expect(result.alternatives).toHaveLength(2);
    expect(result.issues).toEqual([]);
    // A broad regression budget, not a hardware certification. The worker
    // keeps UI input responsive while this deterministic work completes.
    expect(performance.now()-start).toBeLessThan(3000);
  });
});
