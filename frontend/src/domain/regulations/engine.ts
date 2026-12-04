import { edgeLength, validateParcel, type ValidationResult } from '../geometry';
import { aggregate, boundaryRequirements, classify, FAR, integer, nonNegative, OSR, PLANTING, positive, RESIDENTIAL_OPEN, roadSetback } from './calculations';
import { REVIEW_DATE, SOURCES as S, type LegalSource } from './sources';
import type { FeasibilityReport, RuleResult, ScenarioInput, Status } from './types';
import {isSmallHouse,supportedUse,USE_PROFILES} from './profiles';

const display = (n: number | null) => n === null ? 'unknown' : Number(n.toFixed(4)).toLocaleString('en-GB',{maximumFractionDigits:4});
const baseAssumptions = ['Synthetic scenario; values are declared assumptions, not surveyed building measurements.','One new single-use building; no FAR bonus, existing floor area, subdivision allocation or mixed use assumed.','Assumed Y.5-10 rule profile only. Actual geographic zoning and containment are UNKNOWN; no authoritative boundary included.'];
const applicability:Record<string,string>={
  geometry:'Any parcel input. Engineering/topology validity only; no geographic zoning verification.',
  inputs:'Any declared schedule. Engineering consistency checks; absent values are handled by dependent rules.',
  classification:'Single building. Per-building GFA and classification height; flat roof/equal datum only in this scenario.',
  use:'Collective residential in ย.5. Clause 12(11) prohibition triggers only where GFA >10,000 m², subject to its exceptions.',
  'zoning-frontage':'Optional clause 36(4) road route for the >10,000 m² collective-residential exception, not a universal frontage minimum.',
  far:'ย.5 land uses under clause 12 final paragraph; all assumed site GFA, existing/subdivision allocations not established.',
  osr:'ย.5 land uses under clause 12 final paragraph; uncovered space / total GFA, alongside building-control minima.',
  'residential-open':'Residential buildings under BMA52(1); mixed residential would also require52(1), but mixed use is outside scope.',
  'national-open':'Residential and collective-residential buildings under MR55 clause33(1), using the largest floor area.',
  'combined-open':'Collective residential when the plan OSR, BMA site minimum and national largest-floor minimum all apply.',
  planting:'ย.5 permeable planting requirement under plan12 final paragraph(2); qualifying actual open space is the denominator.',
  'access-evidence':'Any claim of direct public-road frontage or lawful development access; actual legal facts require corroboration.',
  'high-access':'Height ≥23 m OR per-building GFA ≥10,000 m². 10 m ROW through30,000 m², 18 m above30,000 m²; frontage/site corridor12 m.',
  'road-setback':'Collective residential near a public road. Narrow-road basic branch plus national >2-storey/>8 m or BMA large-building branch and all-around minima.',
  'side-setback':'Building side adjacent to assumed private boundary; openings/storeys/height, all-around minima and high-rise/extra-large rules combine.',
  'rear-setback':'Building rear adjacent to assumed private boundary; same relevant opening/all-around rules, not an invented generic rear setback.',
  height:'Road-related height at every point. Here restricted to one straight nearest road, parallel clearance and flat roof with equal road/ground levels.',
  'fire-ring':'Height ≥23 m OR per-building GFA ≥10,000 m²; unobstructed circulation independent of boundary clearance.',
  'mapped-roads':'Valid parcel within the cached OSM extract. Positive centreline intersections are spatial warnings, not legal boundaries.',
  'retail-overlay':'Only defined retail/wholesale building categories. Pure collective residential is NOT APPLICABLE; unsupported other uses UNKNOWN.',
  'building-geometry':'Any declaration of GFA, qualifying open space, planting or clearance without corresponding measured building geometry.',
  'other-controls':'Additional legal currency, contextual overlays, public-way relationship and approvals not established by this narrow model.',
};

export function evaluateFeasibility(input: ScenarioInput, validatedGeometry?:ValidationResult): FeasibilityReport {
  const { proposal:p } = input;
  const geometry = validatedGeometry??validateParcel(input.points);
  const area = geometry.valid ? geometry.area : null;
  const collective=p.use==='collective-residential',house=p.use==='detached-house',office=p.use==='small-office';
  const supported=supportedUse(p.use);
  const residential = collective||house;
  const openFraction=supportedUse(p.use)?USE_PROFILES[p.use].openFraction:null;
  const single = p.buildingCount === 1;
  const flat = p.roof === 'flat';
  const gfa = positive(p.gfa) ? p.gfa : null;
  const height = positive(p.height) ? p.height : null;
  const floors = integer(p.storeys) ? p.storeys : null;
  const open = nonNegative(p.openSpace) ? p.openSpace : null;
  const planted = nonNegative(p.plantingArea) ? p.plantingArea : null;
  const floor = positive(p.largestFloorArea) ? p.largestFloorArea : null;
  const width = positive(input.roadWidth) ? input.roadWidth : null;
  const frontage = geometry.valid && input.frontage !== null && Number.isInteger(input.frontage) && input.frontage >= 0 && input.frontage < input.points.length ? edgeLength(input.points,input.frontage) : null;
  const numericClass = single && flat && gfa !== null && height !== null ? classify(gfa,height) : null;
  const classification = { large:numericClass?.large ?? (single && gfa !== null && gfa > 2000 ? true : null), extraLarge:single && gfa !== null ? gfa >= 10000 : null, highRise:single && flat && height !== null ? height >= 23 : null };
  const highAccess = classification.extraLarge === true || classification.highRise === true ? true : classification.extraLarge === false && classification.highRise === false ? false : null;
  const rules: RuleResult[] = [];
  function add(id: string,title: string,sources:LegalSource[],patch:Partial<Omit<RuleResult,'id'|'title'|'sources'>> = {}) {
    const result:RuleResult = { id,title,sources,status:'UNKNOWN',applicability:applicability[id]??'Applicability not established.',calculation:'Cannot determine from available inputs.',actual:null,required:null,unit:'',explanation:'Applicable evidence is incomplete.',assumptions:[...baseAssumptions],confidence:'INSUFFICIENT EVIDENCE',...patch };
    rules.push(result);return result;
  }
  function compare(id:string,title:string,sources:LegalSource[],actual:number|null,required:number|null,operator:'min'|'max',expression:string,explanation:string) {
    return add(id,title,sources,{ actual,required,unit:'m²',calculation:expression,explanation,
      status:actual === null || required === null ? 'UNKNOWN' : (operator === 'max' ? actual <= required : actual >= required) ? 'PASS':'FAIL',
      confidence:actual === null || required === null ? 'INSUFFICIENT EVIDENCE':'VERIFIED TEXT / SCENARIO INPUTS' });
  }

  add('geometry','Parcel geometry',[S.ratios],{status:geometry.valid?'PASS':'FAIL',calculation:geometry.valid?`Projected site area = ${display(area)} m²; engineering validity only.`:geometry.issues.join(' '),explanation:'Geometry/editor check, not geographic zoning identification or legal permission. All site-based rules use this same projected result.',actual:area,unit:'m²',confidence:'VERIFIED TEXT / SCENARIO INPUTS'});
  add('zoning-evidence','Actual geographic zoning identification',[S.ratios],{status:'UNKNOWN',applicability:'Every parcel in this synthetic-only release variant.',calculation:'No authoritative zoning dataset is included. Actual zoning = UNKNOWN.',explanation:'The cited statute supports an assumed rule profile only. Coordinates and OSM context do not identify applicable zoning.'});
  add('containment-evidence','Authoritative zoning containment',[S.ratios],{status:'UNKNOWN',applicability:'Every parcel in this synthetic-only release variant.',calculation:'No verified Y.5-10 boundary is included; boundary distance and full-parcel containment = UNKNOWN.',explanation:'A valid polygon is not evidence of its zoning. The missing geographic gate must prevent unconditional PASS.'});

  const numericFields = ['gfa','largestFloorArea','openSpace','plantingArea','height','storeys','frontClearance','sideClearance','rearClearance','continuousRoadWidth','connectingRoadWidth','secondConnectingRoadWidth','distanceToQualifyingRoad','platformBoundaryDistance','fireAccessWidth'] as const;
  const bad = numericFields.filter(key => p[key] !== null && !nonNegative(p[key]));
  if (p.gfa === 0) bad.push('gfa');
  if (p.height === 0) bad.push('height');
  if (p.storeys !== null && !integer(p.storeys)) bad.push('storeys');
  if (p.largestFloorArea === 0) bad.push('largestFloorArea');
  const invalid = [...new Set(bad)].map(key=>`Invalid ${key}.`);
  for(const key of ['operatingArea','externalOperatingArea','floorHeight'] as const)if(p[key]!=null&&!nonNegative(p[key]))invalid.push(`Invalid ${key}.`);
  if (!integer(p.buildingCount)) invalid.push('Building count must be a positive integer.');
  if (input.roadWidth !== null && !positive(input.roadWidth)) invalid.push('Road width must be positive or unknown.');
  if (input.frontage !== null && frontage === null) invalid.push('Select a valid frontage edge.');
  if (area !== null && open !== null && open > area) invalid.push('Declared open space exceeds site area.');
  if (open !== null && planted !== null && planted > open) invalid.push('Planting must be a subset of qualifying open space.');
  if (single && floor !== null && gfa !== null && floor > gfa) invalid.push('Largest floor area exceeds total GFA.');
  if (single && area !== null && floor !== null && open !== null && floor+open>area) invalid.push('Largest roofed floor plus declared uncovered space exceeds the site in this no-exemptions model.');
  if (single && floor !== null && floors !== null && gfa !== null && floor*floors < gfa) invalid.push('GFA exceeds the declared largest-floor × storeys capacity.');
  add('inputs','Scenario input consistency',[S.ratios,S.nationalOpen],{status:invalid.length?'FAIL':'PASS',calculation:invalid.length?invalid.join(' '):'Finite, non-negative values; positive GFA/height and integer storeys; planting ⊆ open space ⊆ site.',explanation:'Input validation does not prove that declared spaces fit an actual building. Missing values stay UNKNOWN in dependent checks.',confidence:'VERIFIED TEXT / SCENARIO INPUTS'});

  add('classification','Building classification',[S.classification],{status:numericClass?'PASS':'UNKNOWN',calculation:`Large: ${classification.large ?? 'unknown'}; extra-large: ${classification.extraLarge ?? 'unknown'}; high-rise: ${classification.highRise ?? 'unknown'}.`,explanation:'Large: GFA >2,000 m² or height ≥15 m with GFA >1,000 m². Extra-large: per-building GFA ≥10,000 m². High-rise: classification height ≥23 m. Flat roof and equal road/ground reference levels assumed; other roof/multiple-building measurements need review.',confidence:numericClass?'VERIFIED TEXT / SCENARIO INPUTS':'INSUFFICIENT EVIDENCE'});

  const road30Checks = [frontage === null?null:frontage>=30,width===null?null:width>=30,
    nonNegative(p.continuousRoadWidth)?p.continuousRoadWidth>=30:null,nonNegative(p.connectingRoadWidth)?p.connectingRoadWidth>=30:null,
    nonNegative(p.secondConnectingRoadWidth)?p.secondConnectingRoadWidth>=16:null,nonNegative(p.distanceToQualifyingRoad)?p.distanceToQualifyingRoad<=500:null];
  const road30 = road30Checks.includes(false)?false:road30Checks.every(v=>v===true)?true:null;
  const station = nonNegative(p.platformBoundaryDistance)?p.platformBoundaryDistance<=500:null;
  let useStatus:Status='UNKNOWN';
  if (collective && single && gfa!==null) {
    if (gfa<=10000) useStatus='PASS';
    else if (road30===true || station===true) useStatus='PASS';
    else if (road30===false && station===false && p.publicLowIncomeProject===false) useStatus='FAIL';
  }
  add('use','Collective-residential use threshold',[S.use,S.roadException],{status:useStatus,actual:gfa,required:10000,unit:'m²',calculation:`GFA ${display(gfa)} ${gfa!==null&&gfa>10000?'>':'≤'} 10,000 m²; >10,000 road exception: ${road30??'unknown'}; platform-distance exception: ${station??'unknown'}.`,explanation:'PASS means this particular zoning prohibition is not triggered or a declared numeric exception is met; it is not planning approval. Public low-income exception requires authority evidence and never passes solely from a boolean. Other uses and multi-building allocations are unsupported/UNKNOWN.',confidence:useStatus==='UNKNOWN'?'INSUFFICIENT EVIDENCE':'VERIFIED TEXT / SCENARIO INPUTS'});
  if(house||office){
    const use=rules.at(-1)!;
    Object.assign(use,{title:house?'Detached dwelling — reviewed use list':'Office operating-area threshold',sources:[house?S.houseUse:S.officeUse],applicability:house?'One detached dwelling, no subdivision or mixed use; reviewed Y.5 negative-use list.':'One standalone office; clause 12(13) operating-area threshold. Larger-office exceptions are not evaluated.',status:house&&single&&gfa!==null?'PASS':office&&single&&nonNegative(p.operatingArea)?p.operatingArea<=300?'PASS':'UNKNOWN':'UNKNOWN',actual:house?gfa:p.operatingArea??null,required:office?300:null,calculation:house?'Ordinary detached dwelling not expressly prohibited in reviewed clause 12 list; remaining controls unresolved.':`Declared total operating area ${display(p.operatingArea??null)} m²; bounded threshold 300 m².`,explanation:'This is a narrow use check, not permission. Above the office threshold, exceptions require separate legal/access evidence and stay UNKNOWN.',confidence:'QUALIFIED'});
    add('type-scope','Bounded building-type scenario',[house?S.around:S.officeUse],{status:!single||p.roof!=='flat'?'UNKNOWN':house?gfa===null?'UNKNOWN':gfa<=300?'PASS':'FAIL':!nonNegative(p.operatingArea)?'UNKNOWN':p.operatingArea<=300?'PASS':'FAIL',actual:house?gfa:p.operatingArea??null,required:300,unit:'m²',applicability:'Approved model scope, not a universal statutory size prohibition.',calculation:house?`GFA ${display(gfa)} ≤300 m² for the bounded detached-house profile.`:`Operating area ${display(p.operatingArea??null)} ≤300 m² for the bounded small-office profile.`,explanation:'FAIL here means outside this supported scenario. It does not assert that every larger building is prohibited by law.',confidence:'QUALIFIED'});
    if(office)add('office-area-evidence','Office operating-area accounting',[S.officeUse],{status:'UNKNOWN',applicability:'Office uses, including associated external activity.',calculation:'Operating area must include all associated internal and external activity under clause 4; declaration is not measured activity evidence.',explanation:'GFA alone is not the legal operating-area definition. Measured designs conservatively count every full floor plus declared external activity; allocation and absence of other associated uses remain unverified.'});
    add('type-layout','Type-specific internal layout / other approvals',[S.layout,S.other],{status:'UNKNOWN',applicability:'Detached dwelling or office internal layout, occupancy, parking, accessibility and approvals.',calculation:'No room, corridor, stairs, sanitary, parking or fire-egress layout is generated.',explanation:'Size limits do not waive other controls. No unsupported numeric rules are substituted for missing evidence.'});
    compare('floor-height','Type-specific floor-to-floor height',[S.floorHeight],positive(p.floorHeight)?p.floorHeight:null,house?2.6:3,'min',`Declared floor-to-floor ${display(p.floorHeight??null)} m; ordinary ${house?'residential minimum 2.6':'office minimum 3.0'} m.`,'This is floor-to-floor height, not a clear-headroom check. Room uses, services and exceptions require layout review.').unit='m';
  }
  add('zoning-frontage','30 m zoning-road exception',[S.roadException],{status:!collective?'NOT APPLICABLE':gfa===null?'UNKNOWN':gfa<=10000?'NOT APPLICABLE':road30===null?'UNKNOWN':road30?'PASS':station===true?'NOT APPLICABLE':'UNKNOWN',calculation:'Clause 36(4): frontage ≥30 m; continuous ROW ≥30 m; connecting roads ≥30 m and ≥16 m; parcel ≤500 m from qualifying road boundary.',explanation:'Only the >10,000 m² collective-residential road-exception route is modelled. Station/public low-income alternatives are separate. Failure of this optional route alone is not a prohibition while another exception is unresolved.'});

  const maxGfa=area===null?null:FAR*area;
  const osrOpen=gfa===null?null:OSR*gfa;
  const residentialOpen=area===null||!residential?null:RESIDENTIAL_OPEN*area;
  const localOpen=area===null||openFraction===null?null:openFraction*area;
  const nationalOpen=floor===null||openFraction===null?null:openFraction*floor;
  const combinedOpen=osrOpen===null||localOpen===null||nationalOpen===null?null:Math.max(osrOpen,localOpen,nationalOpen);
  const plantingRequired=open===null?null:PLANTING*open;
  compare('far','Floor Area Ratio',[S.ratios],gfa,maxGfa,'max',`4.0 × ${display(area)} = ${display(maxGfa)} m² maximum GFA. Declared GFA ${display(gfa)} m².`,'Base FAR only. Includes all assumed site GFA; no bonus or previous subdivision allocation is granted.');
  compare('osr','Open Space Ratio',[S.ratios],open,osrOpen,'min',`7.5% × ${display(gfa)} = ${display(osrOpen)} m². Declared qualifying open space ${display(open)} m².`,'OSR uses total GFA, not site area. Building-control minima also apply.');
  const resRule=compare('residential-open','Residential minimum open space',[S.residentialOpen],open,residentialOpen,'min',`30% × site ${display(area)} = ${display(residentialOpen)} m².`,'BMA clause 52(1) is site-based. It is not interchangeable with national MR55 clause 33(1).');
  const natRule=compare('national-open','National residential open space',[S.nationalOpen],open,nationalOpen,'min',`30% × largest floor ${display(floor)} = ${display(nationalOpen)} m².`,'National denominator is the largest floor, not site or GFA; both national and BMA tests are retained.');
  if (!residential) {resRule.status='NOT APPLICABLE';natRule.status='NOT APPLICABLE';}
  if(office){
    compare('office-open','Nonresidential minimum open space',[S.officeOpen],open,localOpen,'min',`10% × site ${display(area)} = ${display(localOpen)} m².`,'Pure office only; mixed residential would invoke the 30% residential branch.');
    Object.assign(natRule,{title:'National nonresidential open space',sources:[S.nationalOfficeOpen],status:open===null||nationalOpen===null?'UNKNOWN':open>=nationalOpen?'PASS':'FAIL',confidence:open===null||nationalOpen===null?'INSUFFICIENT EVIDENCE':'VERIFIED TEXT / SCENARIO INPUTS',required:nationalOpen,applicability:'Pure nonresidential office under MR55 33(2).',calculation:`10% × largest floor ${display(floor)} = ${display(nationalOpen)} m².`,explanation:'National largest-floor denominator is independent of the BMA site-based minimum.'});
  }
  compare('combined-open','Controlling open-space minimum',[S.ratios,office?S.officeOpen:S.residentialOpen,office?S.nationalOfficeOpen:S.nationalOpen],open,combinedOpen,'min',`max(OSR ${display(osrOpen)}, BMA ${display(localOpen)}, MR55 ${display(nationalOpen)}) = ${display(combinedOpen)} m².`,'Every applicable minimum must be met; passing the lower OSR threshold alone is insufficient. Unsupported-use combined requirements remain UNKNOWN.');
  compare('planting','Permeable planting area',[S.ratios],planted,plantingRequired,'min',`50% × declared qualifying open space ${display(open)} = ${display(plantingRequired)} m² permeable planting.`,'The denominator is the open space actually declared, not half of the minimum required open space. Roof gardens are not assumed qualifying permeable ground.');

  add('access-evidence','Public-road frontage & legal access evidence',[S.publicWay,S.publicRoadDefinition,S.bmaRoad],{status:'UNKNOWN',actual:frontage,unit:'m',calculation:`Selected fictional frontage ${display(frontage)} m; hypothetical ROW ${display(width)} m. No registered/certified route evidence.`,explanation:'The app cannot verify public status, title boundaries, direct legal frontage, registered rights or route continuity. A mapped centreline intersection is not legal access.',assumptions:['The selected corridor and continuous connection are hypothetical. No ownership, public status or certified ROW is inferred.']});
  const minHighRoad= gfa!==null && gfa>30000?18:10;
  const highChecks=[frontage===null?null:frontage>=12,width===null?null:width>=minHighRoad,
    nonNegative(p.continuousRoadWidth)?p.continuousRoadWidth>=minHighRoad:null,nonNegative(p.connectingRoadWidth)?p.connectingRoadWidth>=minHighRoad:null,
    nonNegative(p.fireAccessWidth)?p.fireAccessWidth>=12:null,p.fireRouteClear];
  add('high-access','High-rise / extra-large access',[S.highAccess],{status:highAccess===false?'NOT APPLICABLE':highAccess===null?'UNKNOWN':highChecks.includes(false)?'FAIL':highChecks.every(v=>v===true)?'PASS':'UNKNOWN',required:highAccess?minHighRoad:null,unit:'m ROW',calculation:`If applicable: frontage ≥12 m; ROW/continuous route/connected road ≥${minHighRoad} m; clear site access ≥12 m.`,explanation:'Triggered at height ≥23 m OR per-building GFA ≥10,000 m². ROW threshold becomes 18 m only above 30,000 m². Fire-route clearance and continuous site access are distinct from public-road width.'});

  const scoped=supported&&single&&flat;
  const boundaries=scoped&&height!==null&&floors!==null&&numericClass&&highAccess!==null?boundaryRequirements(height,floors,numericClass.large,highAccess,house&&gfa!==null&&isSmallHouse(p.use,gfa)):null;
  const road = scoped&&width!==null&&height!==null&&floors!==null&&gfa!==null?roadSetback(width,floors,height,gfa,office):null;
  const roadRequired=road&&boundaries?Math.max(road.fromBoundary,boundaries.around):null;
  const front=nonNegative(p.frontClearance)?p.frontClearance:null;
  const roadRule=compare('road-setback','Road / front clearance',[S.bmaRoad,S.nationalRoad,S.around,...(highAccess?[S.highSetback]:[])],front,roadRequired,'min',road?`Road branch ${display(road.fromBoundary)} m from near boundary${road.fromCentre!==null?` (= ${road.fromCentre} m from assumed centreline − ROW/2)`:''}; combined front minimum ${display(roadRequired)} m.`:'Requires valid road width, height, storeys, GFA and single-building scope.','Take the larger applicable national/BMA/all-around clearance. BMA small-residential exception does not remove the national MR55 >2-storey/>8 m branch. Symmetric parallel fictional ROW assumed.');
  roadRule.unit='m';
  roadRule.assumptions.push('Front clearance is a declared minimum to the fictional near ROW boundary, not a measured building offset.');

  for (const side of ['side','rear'] as const) {
    const actual=nonNegative(side==='side'?p.sideClearance:p.rearClearance)?(side==='side'?p.sideClearance:p.rearClearance):null;
    const openings=side==='side'?p.sideOpenings:p.rearOpenings;
    let required:number|null=null;
    let uncertain=false;
    if(boundaries) {
      if(openings==='all-storeys') required=boundaries.opening;
      else if(openings==='none') {
        required=boundaries.around;
        // A reduced solid-wall branch cannot be treated as a free waiver.
        if(height!==null && height>15 && actual!==null && actual<boundaries.opening) uncertain=true;
        if(actual!==null && actual<boundaries.opening && p.solidWallParapet!==true) uncertain=true;
      } else {required=boundaries.around;uncertain=true;}
    }
    const rule=compare(`${side}-setback`,`${side==='side'?'Side':'Rear'} boundary clearance`,[S.openings,S.around,S.nationalBoundary,...(highAccess?[S.highSetback]:[])],actual,required,'min',`Applicable minimum = max(all-around ${display(boundaries?.around??null)}, openings ${openings==='all-storeys'?display(boundaries?.opening??null):openings}). Declared ${display(actual)} m.`,'Openings assumed on all storeys up to the declared height when selected. BMA ≥3rd-storey/>9 m opening branch requires 3 m, even if a lower national branch gives 2 m. No generic rear setback is invented. Collective use does not receive the ≤300 m² detached-house exception.');
    rule.unit='m';
    if(openings==='none' && boundaries && height!==null && height<=15 && actual!==null && actual<boundaries.opening && p.solidWallParapet===false){rule.status='FAIL';rule.explanation+=' Declared solid-wall/parapet conditions are not met, so the reduced branch cannot pass.';}
    if(uncertain && rule.status!=='FAIL') {rule.status='UNKNOWN';rule.confidence='INSUFFICIENT EVIDENCE';rule.explanation+=' Opening configuration, solid-wall/parapet conditions or the >15 m reduced-wall interpretation remain unresolved.';}
    if(house&&openings!=='all-storeys'&&rule.status!=='FAIL'){rule.status='UNKNOWN';rule.confidence='INSUFFICIENT EVIDENCE';rule.explanation='Detached-house solid-wall/consent exceptions are not implemented. No neighbor consent is assumed.';}
  }

  const heightLimit=scoped&&width!==null&&front!==null?2*(width+front):null;
  const heightRule=compare('height','Road-related height limit',[S.height,S.nationalHeight],height,heightLimit,'max',`2 × (hypothetical ROW ${display(width)} + declared front clearance ${display(front)}) = ${display(heightLimit)} m.`,'Single straight nearest road, parallel boundary, flat roof and equal road/ground levels assumed. This is not a universal zone height cap. Multiple-road, ≥80 m road exception, roof structures, aviation and other height controls need independent evidence.');
  heightRule.unit='m';
  if(frontage===null){heightRule.status='UNKNOWN';heightRule.confidence='INSUFFICIENT EVIDENCE';roadRule.status='UNKNOWN';roadRule.confidence='INSUFFICIENT EVIDENCE';}

  add('fire-ring','High-rise / extra-large fire circulation',[S.highSetback],{status:highAccess===false?'NOT APPLICABLE':'UNKNOWN',required:highAccess?6:null,unit:'m',calculation:'If applicable: ≥6 m unobstructed fire carriageway around the building, distinct from ≥6 m boundary clearance.',explanation:'No building footprint, turning/access layout or unobstructed fire route has been verified. Boundary scalar values alone cannot pass this check.'});
  add('mapped-roads','Mapped-road spatial conflict',[S.publicWay],{status:geometry.roadConflicts===null?'UNKNOWN':geometry.roadConflicts.length?'UNKNOWN':'NOT APPLICABLE',calculation:geometry.roadConflicts===null?'Cannot intersect invalid geometry.':`${geometry.roadConflicts.length} cached OSM centrelines intersect/touch the parcel: ${geometry.roadConflicts.map(r=>r.id).join(', ')||'none in snapshot'}.`,explanation:'Potential spatial conflict only. OSM lines do not establish legal road boundaries, public ownership or access. A negative result is not a legal clearance; snapshot coverage is limited.',assumptions:['OSM road geometry, © OpenStreetMap contributors / ODbL; geometry is intersected in the canonical projected pipeline.']});
  add('retail-overlay','Retail/wholesale category applicability',[S.retail],{status:supported?'NOT APPLICABLE':'UNKNOWN',calculation:'Pure residential or standalone office in the supported scenario is not the defined retail/wholesale category.',explanation:'No mapped retail overlay is included or spatially verified. No mixed-use or retail activity is assumed.'});
  add('building-geometry','Declared schedule vs building geometry',[S.ratios,S.residentialOpen,S.openings],{status:'UNKNOWN',calculation:'No measured building footprint, floor plates, roof coverage or planting polygons are supplied in Phase 3.',explanation:'GFA, open space, planting and clearances are declared scalar scenario inputs. Actual geometry-based accounting and spatial fit must use the same pipeline in Phase 4; passing scalar arithmetic cannot certify a design.'});
  add('other-controls','Other controls & legal currency',[S.other,S.emergency],{status:'UNKNOWN',calculation:`Sources reviewed ${REVIEW_DATE}. Some commencement-day reconciliation remains qualified; additional overlays/approvals are not cleared.`,explanation:'BMA 52(6)–(7)/53 public-way relationship, inter-building distances, fire/parking/EIA, aviation and other overlays may apply. MR69 emergency facilities apply to qualifying buildings. No exact legal frontage or site context exists for this synthetic scenario.'});
  if(house||office){
    for(const id of ['road-setback','side-setback','rear-setback','height','combined-open','national-open']){
      const r=rules.find(r=>r.id===id)!;
      r.applicability=`${USE_PROFILES[p.use as 'detached-house'|'small-office'].label}; one flat-roof building with all-storey openings in generated designs. ${r.sources.map(s=>s.clause).join('; ')}.`;
    }
    rules.find(r=>r.id==='road-setback')!.explanation='Combine the national/local road branch and applicable all-around minimum. Office assumes commercial/service use for the stricter road branch; the bounded dwelling exception does not waive national height/storey branches. Access remains unverified.';
    if(office)rules.find(r=>r.id==='road-setback')!.assumptions.push('Office is treated as commercial business/service for conservative setbacks. Precise use/layout classification remains unresolved in type-layout.');
    for(const id of ['side-setback','rear-setback']){
      const r=rules.find(r=>r.id===id)!;
      r.explanation=r.explanation.replace('Collective use does not receive the ≤300 m² detached-house exception.','');
      r.explanation+=' House exception only affects the ≤15 m, ≤300 m² all-around branch; opening distances still apply. No solid-wall consent exemption is granted.';
    }
  }
  const counts:Record<Status,number>={PASS:0,FAIL:0,UNKNOWN:0,'NOT APPLICABLE':0};
  rules.forEach(rule=>{rule.applicability='Assumed rule profile only; geographic applicability UNKNOWN. '+rule.applicability;});
  rules.forEach(rule=>counts[rule.status]++);
  return {version:`y5-10-${REVIEW_DATE}-phase3`,geometry,classification,rules,counts,overall:aggregate(rules.map(r=>r.status)),metrics:{maxGfa,osrOpen,residentialOpen,combinedOpen,plantingRequired}};
}
