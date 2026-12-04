import { roadPoints, signedArea, validateParcel, type Point, type ValidationResult } from '../geometry';
import { evaluateFeasibility } from '../regulations/engine';
import { aggregate, boundaryRequirements, classify, roadSetback } from '../regulations/calculations';
import {isSmallHouse,supportedUse} from '../regulations/profiles';
import { SOURCES } from '../regulations/sources';
import type { FeasibilityReport, RuleResult, ScenarioInput, Status } from '../regulations/types';
import {DEFAULT_DESIGN, type DesignSettings, type Alternative, type SpatialReport, type WorkspaceInput, type WorkspaceReport, type Floor, type EnvelopeBand} from './model';
export {DEFAULT_DESIGN};
export type {DesignSettings, Alternative, SpatialReport, WorkspaceInput, WorkspaceReport, Floor} from './model';
import { contextBuildings, contextRoads } from './context';
import { EMPTY, area, bounds, clearance, corridor, difference, fitFootprint, intersect, polygon, takeArea, union, type Surface } from './topology';

const f=(x:number)=>Number(x.toFixed(3));
let validationCache:{key:string;value:ValidationResult}|undefined;
function validated(points:Point[]){const key=JSON.stringify(points);if(validationCache?.key===key)return validationCache.value;const value=validateParcel(points);validationCache={key,value};return value;}
type Prepared={key:string;site:Surface;exclusions:Surface;contextConflicts:string[];fictionalConflict:boolean;setbacks:Map<string,Surface>};
let prepared:Prepared|undefined;
function prepare(input:ScenarioInput,settings:DesignSettings):Prepared {
  const key=JSON.stringify([input.points,input.frontage,input.roadWidth,settings.roadBuffer]);
  if(prepared?.key===key)return prepared;
  const site=polygon(input.points),b=bounds(site);
  let exclusions=intersect(site,polygon(roadPoints(input.points,input.frontage,input.roadWidth!)));
  const fictionalConflict=area(exclusions)>0.001;
  for(const road of contextRoads){
    const xs=road.points.map(p=>p[0]),ys=road.points.map(p=>p[1]),margin=settings.roadBuffer;
    if(Math.max(...xs)<b.minX-margin||Math.min(...xs)>b.maxX+margin||Math.max(...ys)<b.minY-margin||Math.min(...ys)>b.maxY+margin)continue;
    const strip=intersect(site,corridor(road.points,settings.roadBuffer));
    if(area(strip)>0)exclusions=union(exclusions,strip);
  }
  const contextConflicts=contextBuildings.filter(c=>area(intersect(c.geometry,site))>0.001).map(c=>c.id);
  prepared={key,site,exclusions,contextConflicts,fictionalConflict,setbacks:new Map()};return prepared;
}

function frame(points:Point[],frontage:number){
  const a=points[frontage],b=points[(frontage+1)%points.length],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy),sign=signedArea(points)>0?1:-1;
  const tangent:Point=[dx/len,dy/len],normal:Point=[-dy/len*sign,dx/len*sign];
  const depth=(p:Point)=>(p[0]-a[0])*normal[0]+(p[1]-a[1])*normal[1];
  return {a,tangent,normal,depth};
}
export function roadHeightClip(site:Surface,points:Point[],frontage:number,width:number,height:number):Surface {
  const {a,tangent:t,normal:n}=frame(points,frontage),extent=100000;
  const d=height/2-width;
  const depths=site.coordinates.flat(2).map(p=>(p[0]-a[0])*n[0]+(p[1]-a[1])*n[1]);
  if(!depths.length||d>Math.max(...depths))return EMPTY;
  if(d<=Math.min(...depths))return site;
  const at=(x:number,y:number):Point=>[a[0]+t[0]*x+n[0]*y,a[1]+t[1]*x+n[1]*y];
  return intersect(site,polygon([at(-extent,d),at(extent,d),at(extent,extent),at(-extent,extent)]));
}
/** Difference buffered *segments*, not infinite half-planes: concave parcels
 * survive. Square ends are conservative at reflex corners and avoid treating
 * an inscribed approximation of a round cap as an exact legal clearance. */
export function setbackSurface(site:Surface,frontage:number,front:number,other:number):Surface {
  // Convex exterior-only parcels admit exact directed half-plane clipping.
  // Concave parcels/holes MUST use finite segment buffers below: applying
  // infinite side half-planes there would erase valid lobes/components.
  if(site.coordinates.length===1&&site.coordinates[0].length===1){
    const p=site.coordinates[0][0].slice(0,-1),sign=signedArea(p)>=0?1:-1;
    const convex=p.every((a,i)=>{const b=p[(i+1)%p.length],c=p[(i+2)%p.length];return sign*((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]))>=0;});
    if(convex){
      let clipped=[...p];
      for(let i=0;i<p.length&&clipped.length;i++){
        const a=p[i],b=p[(i+1)%p.length],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
        const nx=-(b[1]-a[1])/length*sign,ny=(b[0]-a[0])/length*sign,d=i===frontage?front:other;
        const depth=(v:Point)=>(v[0]-a[0])*nx+(v[1]-a[1])*ny-d;
        const output:Point[]=[];
        for(let j=0;j<clipped.length;j++){
          const previous=clipped[(j+clipped.length-1)%clipped.length],current=clipped[j],dp=depth(previous),dc=depth(current);
          if((dp>=0)!==(dc>=0)){const t=dp/(dp-dc);output.push([previous[0]+t*(current[0]-previous[0]),previous[1]+t*(current[1]-previous[1])]);}
          if(dc>=0)output.push(current);
        }
        clipped=output;
      }
      return clipped.length>=3&&Math.abs(signedArea(clipped))>1e-8?polygon(clipped):EMPTY;
    }
  }
  let result=site;
  site.coordinates.forEach((rings,component)=>rings.forEach((ring,hole)=>{
    for(let i=0;i<ring.length-1;i++){
      const d=component===0&&hole===0&&i===frontage?front:other;
      if(d>0)result=difference(result,corridor([ring[i],ring[i+1]],d,true));
    }
  }));
  return result;
}
function baseEnvelope(input:ScenarioInput,settings:DesignSettings,h:number,storeys:number,gfa:number){
  const high=h>=23||gfa>=10000;
  const req=boundaryRequirements(h,storeys,classify(gfa,h).large,high,isSmallHouse(input.proposal.use,gfa));
  const front=Math.max(req.around,roadSetback(input.roadWidth!,storeys,h,gfa,input.proposal.use==='small-office').fromBoundary);
  const p=prepare(input,settings),key=`${front}|${req.opening}`;
  let result=p.setbacks.get(key);
  if(!result){result=difference(setbackSurface(p.site,input.frontage!,front,req.opening),p.exclusions);p.setbacks.set(key,result);}
  return result;
}
function envelopeAt(input:ScenarioInput,settings:DesignSettings,h:number,storeys:number,gfa:number){
  return roadHeightClip(baseEnvelope(input,settings,h,storeys,gfa),input.points,input.frontage!,input.roadWidth!,h);
}
/** Top-of-band clipping under one fixed whole-building classification/setback
 * scope. Never relax whole-building setbacks for a lower slice of a tall design.
 * The staircase is inside the affine road-height plane, not a claimed exact
 * maximum; the original full-cap conservative prism remains available. */
export function steppedEnvelope(base:Surface,points:Point[],frontage:number,width:number,cap:number):EnvelopeBand[]{
  const bands:EnvelopeBand[]=[];
  for(let z=0;z<cap;z+=2){
    const top=Math.min(cap,z+2),geometry=roadHeightClip(base,points,frontage,width,top);
    if(!geometry.coordinates.length)continue;
    const previous=bands.at(-1);
    if(previous&&previous.top===z&&previous.geometry===geometry)previous.top=top;
    else bands.push({base:z,top,geometry});
  }
  return bands;
}
function spatialRule(id:string,title:string,status:Status,calculation:string,explanation:string):RuleResult {
  return {id,title,status,calculation,explanation,actual:null,required:null,unit:'',applicability:'Conditional synthetic geometry, one flat-roof building of the selected use.',assumptions:['EPSG:32647 metric geometry. No property rights, permission or certification asserted.','Equal road/ground datum; all-storey openings; flat roof; no GFA exclusions or bonuses.'],sources:[],confidence:'QUALIFIED'};
}
function measuredReport(input:ScenarioInput,design:Omit<Alternative,'report'>,settings:DesignSettings,exclusions:Surface,geometry:ValidationResult):FeasibilityReport {
  const d=design;
  const report=evaluateFeasibility({...input,proposal:{...input.proposal,buildingCount:1,gfa:d.gfa,operatingArea:d.operatingArea,floorHeight:d.available?settings.floorHeight:null,largestFloorArea:d.largestFloor,openSpace:d.openArea,plantingArea:d.plantingArea,height:d.height,storeys:d.available?d.storeys:null,roof:'flat',frontClearance:d.front,sideClearance:d.side,rearClearance:d.rear,sideOpenings:'all-storeys',rearOpenings:'all-storeys'}},geometry);
  const officeEvidence=report.rules.find(r=>r.id==='office-area-evidence');
  if(officeEvidence){officeEvidence.calculation=`Conservative internal operating area = sum of every full generated plate ${f(d.gfa)} m²; external associated activity declaration = ${d.externalOperatingArea===null?'UNKNOWN':f(d.externalOperatingArea)+' m²'}; total = ${d.operatingArea===null?'UNKNOWN':f(d.operatingArea)+' m²'}.`;officeEvidence.assumptions.push('All generated floor area counted as operating area; external activity and absence of other uses not independently verified.');}
  report.rules=report.rules.map(r=>({...r,calculation:r.calculation.replaceAll('Declared','Measured').replaceAll('declared','measured'),assumptions:r.assumptions.map(a=>a.replace('values are declared assumptions, not surveyed building measurements.','building quantities measured from generated metric geometry; legal context remains assumed.').replace('Front clearance is a declared minimum to the fictional near ROW boundary, not a measured building offset.','Front clearance is the measured shortest distance to the selected fictional frontage segment.'))}));
  if(d.available&&d.height!==null&&input.frontage!==null&&input.roadWidth!==null){
    const {depth}=frame(input.points,input.frontage);
    const minimumDepth=Math.min(...d.footprint.coordinates.flat(2).map(depth));
    const legalLimit=2*(input.roadWidth+minimumDepth);
    const rule=report.rules.find(r=>r.id==='height')!;
    rule.required=legalLimit;rule.status=d.height<=legalLimit?'PASS':'FAIL';
    rule.calculation=`Height ${f(d.height)} m ≤ 2 × (assumed ROW ${input.roadWidth} + minimum measured perpendicular road-plane clearance ${f(minimumDepth)}) = ${f(legalLimit)} m.`;
    rule.explanation+=' Every floor-plate vertex is checked against this affine road-height plane; Euclidean distance to the finite frontage segment is not substituted for perpendicular distance.';
  }
  const accounted=area(polygon(input.points))-d.footprintArea-d.openArea-area(exclusions);
  const fit=d.available&&area(difference(d.footprint,d.envelope))<0.001&&area(intersect(d.footprint,exclusions))<0.001&&area(difference(d.planting,d.open))<0.001&&Math.abs(accounted)<0.01;
  report.rules=report.rules.filter(r=>r.id!=='building-geometry');
  const measured=spatialRule('building-geometry','Measured spatial accounting',fit?'PASS':'FAIL',`Σ floor plates = ${f(d.gfa)} m²; roof union ${f(d.footprintArea)} m²; uncovered ${f(d.openArea)} m²; reserved road buffer ${f(area(exclusions))} m²; balance error ${f(accounted)} m².`,fit?'One connected footprint inside its conditional envelope; planting contained in uncovered land; road buffers excluded. Statutory qualification of spaces remains conditional.':'No buildable design or a spatial/accounting constraint failed.');
  measured.sources=[SOURCES.ratios,SOURCES.residentialOpen,SOURCES.openings];
  report.rules.push(measured,spatialRule('scenario-cap','Approved scenario height cap',d.available&&d.height!==null&&d.height<=settings.scenarioCap?'PASS':'FAIL',`Requested height ${f(d.requestedHeight)} m; generated height ${d.height===null?'none':f(d.height)+' m'}; scenario cap ${settings.scenarioCap} m (approved maximum 20 m).`,'Scenario constraint from the approved project brief, NOT a statutory Bangkok height limit. Legal road-height check remains separate.'),spatialRule('spatial-context','Existing mapped-building context','UNKNOWN','Mapped footprints are contextual evidence, not ownership or redevelopment availability.','No demolition, vacancy, acquisition or redevelopment rights are established. Height tags are not certified; absent heights are explicitly estimated.'));
  // Numeric rounding near floor-area equality is handled at the measured
  // input, not by weakening legal thresholds throughout the existing engine.
  report.counts={PASS:0,FAIL:0,UNKNOWN:0,'NOT APPLICABLE':0};
  report.rules.forEach(r=>report.counts[r.status]++);report.overall=aggregate(report.rules.map(r=>r.status));
  report.version+='-spatial4';return report;
}
export function evaluateSpatial(input:ScenarioInput,settings:DesignSettings=DEFAULT_DESIGN,geometry=validated(input.points)):SpatialReport {
  const result:SpatialReport={envelope:EMPTY,bands:[],envelopeMode:'stepped',exclusions:EMPTY,exclusionArea:0,components:0,issues:[],alternatives:[],contextConflicts:[],cap:settings.scenarioCap,siteArea:geometry.area??0};
  if(!geometry.valid){result.issues.push('Valid parcel geometry is required.');return result;}
  if(!supportedUse(input.proposal.use)){result.issues.push('Unsupported building type; no design generated.');return result;}
  if(input.frontage===null||!Number.isInteger(input.frontage)||input.frontage<0||input.frontage>=input.points.length||!input.roadWidth||!Number.isFinite(input.roadWidth)||input.roadWidth<=0){result.issues.push('Select a valid fictional frontage and positive road width.');return result;}
  if(!Object.values(settings).every(Number.isFinite)||settings.targetGfa<=0||settings.floorHeight<=0||![settings.aStoreys,settings.bStoreys].every(n=>Number.isInteger(n)&&n>=1&&n<=60)||settings.scenarioCap<=0||settings.scenarioCap>20||settings.roadBuffer<=0||settings.roadBuffer>30||settings.plantingFraction<0||settings.plantingFraction>1){result.issues.push('Invalid design inputs: positive target/floor height/road buffer, 1–60 integer storeys, cap >0 and ≤20 m, planting fraction 0–1.');return result;}
  if(settings.aStoreys>=settings.bStoreys){result.issues.push('Design A must have fewer storeys than Design B to preserve distinct lower/broader and taller/narrower configurations.');return result;}
  try {
    const p=prepare(input,settings),site=p.site;
    result.exclusions=p.exclusions;result.contextConflicts=p.contextConflicts;
    if(p.fictionalConflict){
      result.issues.push('The fictional road overlaps another part of this concave parcel. Its overlap is reserved and excluded from buildings/open space; legal frontage remains unverified.');
    }
    result.exclusionArea=area(result.exclusions);
    // Conservative full-height envelope. Alternatives independently use their
    // own classification/height, including any stricter ≥10,000 m² branch.
    result.envelope=envelopeAt(input,settings,settings.scenarioCap,Math.ceil(settings.scenarioCap/settings.floorHeight),settings.targetGfa);
    try {result.bands=steppedEnvelope(baseEnvelope(input,settings,settings.scenarioCap,Math.ceil(settings.scenarioCap/settings.floorHeight),settings.targetGfa),input.points,input.frontage,input.roadWidth,settings.scenarioCap);}
    catch {result.envelopeMode='conservative';result.bands=[{base:0,top:settings.scenarioCap,geometry:result.envelope}];result.issues.push('Stepped envelope unavailable; conservative full-height prism retained.');}
    result.components=result.envelope.coordinates.length;
    for(const [id,storeys] of [['A',settings.aStoreys],['B',settings.bStoreys]] as const){
      const height=storeys*settings.floorHeight,issues:string[]=[];
      const envelope=height>settings.scenarioCap?EMPTY:envelopeAt(input,settings,height,storeys,settings.targetGfa);
      const footprint=fitFootprint(envelope,settings.targetGfa/storeys);
      const footprintArea=area(footprint),available=footprintArea>=1;
      if(!available)issues.push('No connected building footprint fits this height and conditional envelope.');
      if(height>settings.scenarioCap)issues.push('Requested height exceeds the approved scenario cap.');
      const floors:Floor[]=available?Array.from({length:storeys},(_,i)=>({number:i+1,base:i*settings.floorHeight,top:(i+1)*settings.floorHeight,geometry:footprint,area:footprintArea})):[];
      const gfa=floors.reduce((sum,x)=>sum+x.area,0),largestFloor=Math.max(0,...floors.map(x=>x.area));
      // Road buffers cannot be credited as private qualifying open space.
      const open=difference(difference(site,footprint),result.exclusions),openArea=area(open);
      const planting=takeArea(open,openArea*settings.plantingFraction),plantingArea=area(planting);
      const {depth}=frame(input.points,input.frontage);
      const edges=input.points.map((a,i)=>({i,points:[a,input.points[(i+1)%input.points.length]],depth:depth([(a[0]+input.points[(i+1)%input.points.length][0])/2,(a[1]+input.points[(i+1)%input.points.length][1])/2])})).filter(e=>e.i!==input.frontage);
      const rear=edges.reduce((max,e)=>e.depth>max.depth?e:max,edges[0]);
      const front=available?clearance(footprint,[input.points[input.frontage],input.points[(input.frontage+1)%input.points.length]]):null;
      const side=available?Math.min(...edges.filter(e=>e.i!==rear.i).map(e=>clearance(footprint,e.points))):null;
      const back=available?clearance(footprint,rear.points):null;
      const targetMet=gfa>=settings.targetGfa-0.01;
      if(!targetMet)issues.push(`Target shortfall ${f(Math.max(0,settings.targetGfa-gfa))} m². Components are preserved; one building uses one connected component.`);
      const external=input.proposal.externalOperatingArea;
      const externalOperatingArea=input.proposal.use==='small-office'&&typeof external==='number'&&Number.isFinite(external)&&external>=0?external:null;
      const operatingArea=input.proposal.use==='small-office'&&available&&externalOperatingArea!==null?gfa+externalOperatingArea:null;
      const data:Omit<Alternative,'report'>={id,available,issues,floors,footprint,open,planting,gfa,operatingArea,externalOperatingArea,largestFloor,footprintArea,openArea,plantingArea,height:available?height:null,storeys:available?storeys:0,requestedHeight:height,requestedStoreys:storeys,front,side:Number.isFinite(side)?side:null,rear:back,envelope,targetMet};
      result.alternatives.push({...data,report:measuredReport(input,data,settings,result.exclusions,geometry)});
    }
    if(!result.envelope.coordinates.length)result.issues.push('No full-height buildable envelope remains. Lower alternatives may still fit.');
  }catch(error){result.envelope=EMPTY;result.alternatives=[];result.issues.push(`Geometry operation failed safely: ${error instanceof Error?error.message:'topology error'}. No stale design is retained.`);}
  return result;
}
export function evaluateWorkspace(input:WorkspaceInput):WorkspaceReport{
  const start=performance.now(),geometry=validated(input.points);
  const report={...evaluateFeasibility(input,geometry),spatial:evaluateSpatial(input,input.design,geometry),calculationMs:0};
  report.calculationMs=performance.now()-start;return report;
}
