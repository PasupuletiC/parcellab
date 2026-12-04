import {describe,it,expect} from 'vitest';
import {SEED,validateParcel,type Point} from '../../frontend/src/domain/geometry';
import {DEFAULT_DESIGN,evaluateWorkspace,steppedEnvelope,roadHeightClip,setbackSurface} from '../../frontend/src/domain/spatial/engine';
import {DEFAULT_PROPOSAL} from '../../frontend/src/domain/regulations/types';
import {area,difference,intersect,polygon,corridor,type Surface} from '../../frontend/src/domain/spatial/topology';
// Independent translated shoelace implementation: no JSTS area/overlay calls.
function ringArea(points:Point[]){const o=points[0];let sum=0;for(let i=0;i<points.length-1;i++)sum+=(points[i][0]-o[0])*(points[i+1][1]-o[1])-(points[i+1][0]-o[0])*(points[i][1]-o[1]);return Math.abs(sum/2);}
function independentArea(s:Surface){return s.coordinates.reduce((sum,rings)=>sum+ringArea(rings[0])-rings.slice(1).reduce((n,r)=>n+ringArea(r),0),0);}
const ellipse=(n:number):Point[]=>Array.from({length:n},(_,i)=>{const t=i/n*2*Math.PI;return [667640+38*Math.cos(t),1531025+23*Math.sin(t)];});
const fixtures:Record<string,Point[]>={rectangle:SEED,clockwise:[...SEED].reverse(),concave:[[667600,1531000],[667680,1531000],[667680,1531050],[667650,1531050],[667650,1531025],[667630,1531025],[667630,1531050],[667600,1531050]],irregular:[[667600,1531000],[667670,1531000],[667680,1531020],[667660,1531050],[667620,1531045],[667600,1531020]],narrow:[[667600,1531000],[667680,1531000],[667680,1531004],[667600,1531004]],small:[[667600,1531000],[667602,1531000],[667602,1531002],[667600,1531002]],vertices200:ellipse(200),vertices500:ellipse(500)};
const scenario=(points=SEED)=>({points,frontage:0,roadWidth:16,proposal:{...DEFAULT_PROPOSAL},design:{...DEFAULT_DESIGN}});
describe('Phase 5 independent spatial audit',()=>{
  for(const [name,points] of Object.entries(fixtures))it(`${name}: independent floor, reserve, planting and site accounting`,()=>{
    const r=evaluateWorkspace(scenario(points));expect(r.geometry.valid).toBe(true);expect(r.spatial.alternatives).toHaveLength(2);
    const reserve=independentArea(r.spatial.exclusions);
    expect(reserve).toBeCloseTo(r.spatial.exclusionArea,5);
    for(const d of r.spatial.alternatives){
      expect(d.gfa).toBeCloseTo(d.floors.reduce((n,f)=>n+independentArea(f.geometry),0),5);
      expect(independentArea(d.footprint)+independentArea(d.open)+reserve).toBeCloseTo(r.geometry.area!,5);
      expect(d.plantingArea).toBeCloseTo(independentArea(d.planting),5);
      expect(area(difference(d.footprint,d.envelope))).toBeLessThan(0.001);
      expect(area(intersect(d.footprint,r.spatial.exclusions))).toBeLessThan(0.001);
      expect(area(difference(d.planting,d.open))).toBeLessThan(0.001);
      expect(d.report.rules.find(r=>r.id==='access-evidence')?.status).toBe('UNKNOWN');
      if(!d.available){expect(d.height).toBeNull();expect(d.storeys).toBe(0);expect(d.report.classification).toEqual({large:null,extraLarge:null,highRise:null});expect(d.report.overall).toBe('FAIL');}
    }
  });
  it('rejects invalid coordinates, crossing and >500 vertex inputs without retaining a design',()=>{
    for(const points of [[[-1,0],[79,0],[79,50],[-1,50]] as Point[],[SEED[0],SEED[2],SEED[1],SEED[3]],ellipse(501)]){
      const r=evaluateWorkspace(scenario(points));expect(r.geometry.valid).toBe(false);expect(r.spatial.alternatives).toEqual([]);expect(r.overall).toBe('FAIL');
    }
  });
  it('every stepped band is under the actual plane; fixed setbacks and fallback are preserved',()=>{
    const p:Point[]=[[0,0],[40,0],[40,40],[0,40]],base=polygon([[3,3],[37,3],[37,37],[3,37]]);
    const bands=steppedEnvelope(base,p,0,2,20);
    expect(bands.length).toBeGreaterThan(1);
    const prism=roadHeightClip(base,p,0,2,20);
    expect(area(bands[0].geometry)).toBeGreaterThan(area(prism));
    for(const b of bands){for(const [x,y] of b.geometry.coordinates.flat(2)){expect(x).toBeGreaterThanOrEqual(3);expect(b.top).toBeLessThanOrEqual(2*(2+y)+1e-7);}expect(area(difference(b.geometry,base))).toBeLessThan(1e-7);}
  });
  it('classification uses generated geometry, not a requested unbuilt high-rise',()=>{
    const input=scenario();input.design.bStoreys=9;
    const d=evaluateWorkspace(input).spatial.alternatives[1];
    expect(d.requestedHeight).toBeCloseTo(28.8);expect(d.height).toBeNull();expect(d.report.classification.highRise).toBeNull();expect(d.report.overall).toBe('FAIL');
  });
  it('convex fast-path remains within the original finite-segment setback model',()=>{
    for(const p of [[[0,0],[40,0],[50,20],[30,50],[0,30]] as Point[],[[0,30],[30,50],[50,20],[40,0],[0,0]] as Point[]]){
      const site=polygon(p),fast=setbackSurface(site,0,2,3);let original=site;
      for(let i=0;i<p.length;i++)original=difference(original,corridor([p[i],p[(i+1)%p.length]],i===0?2:3,true));
      expect(area(difference(fast,original))).toBeLessThan(1e-6);
      expect(area(fast)).toBeGreaterThan(0);
    }
  });
  it('frontage, width, targets, floor heights and planting fractions never reuse a stale cache',()=>{
    for(const frontage of [0,1,2,3])for(const roadWidth of [4,16,30]){
      const input={...scenario(),frontage,roadWidth};const r=evaluateWorkspace(input);
      expect(r.spatial.alternatives).toHaveLength(2);
      for(const d of r.spatial.alternatives)expect(area(difference(d.footprint,d.envelope))).toBeLessThan(0.001);
    }
    for(const targetGfa of [1000,2000,2000.01,3150,10000])for(const plantingFraction of [0,0.5,1]){
      const input=scenario();Object.assign(input.design,{targetGfa,plantingFraction});
      for(const d of evaluateWorkspace(input).spatial.alternatives){
        if(!d.available)continue;
        const planting=d.report.rules.find(r=>r.id==='planting')!;
        expect(planting.status).toBe(plantingFraction<0.5?'FAIL':'PASS');
        expect(d.report.rules.find(r=>r.id==='inputs')?.status).toBe('PASS');
      }
    }
  });
});
