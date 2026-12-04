import type { FeasibilityReport, Proposal, RuleResult, Status } from '../domain/regulations/types';
import { DEFAULT_PROPOSAL } from '../domain/regulations/types';
import { REVIEW_DATE } from '../domain/regulations/sources';
import {USE_PROFILES,supportedUse} from '../domain/regulations/profiles';

const fmt=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('en-GB',{maximumFractionDigits:2});
const statusClass=(status:Status)=>status.toLowerCase().replaceAll(' ','-');
type Props={report:FeasibilityReport|null;proposal:Proposal;onChange:(p:Proposal)=>void};
const numericFields:[keyof Proposal,string,string][]=[
  ['gfa','Hypothetical GFA','m² · one building'],['largestFloorArea','Largest floor area','m² · declared'],
  ['openSpace','Qualifying open space','m² · uncovered'],['plantingArea','Permeable planting area','m² · within open space'],
  ['height','Building height','m · flat roof, equal road/ground levels'],['storeys','Storeys','integer · openings on all storeys'],
];

export default function FeasibilityPanel({report,proposal:p,onChange}:Props){
  const numberField=(key:keyof Proposal,label:string,hint:string)=> <label className="reg-field" key={key}><span>{label}</span><input type="number" aria-label={label} aria-describedby={`reg-hint-${key}`} min="0" step={key==='storeys'?'1':'any'} value={typeof p[key]==='number'?p[key] as number:''} onChange={event=>onChange({...p,[key]:event.target.value===''?null:Number(event.target.value)})}/><small id={`reg-hint-${key}`}>{hint}</small></label>;
  return <section className="feasibility-panel" aria-label="Regulatory feasibility engine" aria-busy={!report}>
    <div className="feasibility-heading"><div><div className="eyebrow">PHASE 03 · RULES & EVIDENCE</div><h2>Feasibility, with the evidence attached.</h2><p>Deterministic checks of declared scenario values. Passing arithmetic does not establish legal or spatial compliance.</p></div><span className={`overall-status ${report?statusClass(report.overall):'unknown'}`} data-testid="overall-status">{report?.overall??'CALCULATING'}</span></div>
    <div className="reg-metrics">
      <div><span>Assumed FAR ceiling · 4.0</span><strong data-testid="max-gfa">{fmt(report?.metrics.maxGfa)} <small>m²</small></strong><p>Conditional profile: site area × 4.0. Geographic applicability UNKNOWN.</p></div>
      <div><span>OSR minimum · 7.5% of GFA</span><strong data-testid="osr-minimum">{fmt(report?.metrics.osrOpen)} <small>m²</small></strong><p>Open space relative to declared total floor area.</p></div>
      <div><span>Residential minimum · 30% of site</span><strong data-testid="residential-minimum">{fmt(report?.metrics.residentialOpen)} <small>m²</small></strong><p>Controlling combined minimum: {fmt(report?.metrics.combinedOpen)} m².</p></div>
    </div>
    <div className="card proposal-card"><div className="card-heading"><h3>Hypothetical building schedule</h3><span className="assumption-tag">DECLARED INPUTS · NOT MEASURED</span></div><p>One new flat-roof building: {supportedUse(p.use)?USE_PROFILES[p.use].label:'unsupported type'}. No bonus, existing development or mixed use. Geometry-based floor/roof/landscape validation is still UNKNOWN.</p><div className="reg-inputs">{numericFields.map(([key,label,hint])=>numberField(key,label,hint))}{p.use!=='collective-residential'&&numberField('floorHeight','Declared floor-to-floor height','m · reference only')}{p.use==='small-office'&&numberField('operatingArea','Declared office operating area','m² · including all associated activities')}</div>
      <details className="advanced-scenario"><summary>Clearances, openings & conditional access inputs</summary>
        <p>All distances are hypothetical. Clearances are minima for the whole proposed building, including relevant projections. The fictional road is assumed straight, parallel to the frontage and nearest to the building.</p>
        <div className="reg-inputs">
          {numberField('frontClearance','Front clearance','m · from fictional near ROW boundary')}
          {numberField('sideClearance','Minimum side clearance','m · to assumed private boundary')}
          {numberField('rearClearance','Rear clearance','m · to assumed private boundary')}
          {(['sideOpenings','rearOpenings'] as const).map(key=><label className="reg-field" key={key}><span>{key==='sideOpenings'?'Side':'Rear'} openings</span><select value={p[key]} onChange={e=>onChange({...p,[key]:e.target.value})}><option value="all-storeys">On all storeys up to stated height</option><option value="none">None · solid-wall conditions unresolved</option><option value="unknown">Unknown configuration</option></select><small>Door/window/balcony/ventilation openings</small></label>)}
          {numberField('continuousRoadWidth','Continuous route ROW','m · assumed minimum along whole route')}
          {numberField('connectingRoadWidth','Connecting public-road ROW','m · assumed first connection')}
          {numberField('secondConnectingRoadWidth','Second connection ROW','m · clause 36(4) alternative requires 16 m')}
          {numberField('distanceToQualifyingRoad','Distance to qualifying road','m · from legal ROW boundary, assumed')}
          {numberField('platformBoundaryDistance','Distance to station platform boundary','m · hypothetical; blank means UNKNOWN')}
          {numberField('fireAccessWidth','Clear site fire-access width','m · separate from public ROW')}
          <label className="reg-field"><span>Continuous fire route clear?</span><select value={p.fireRouteClear===null?'unknown':p.fireRouteClear?'yes':'no'} onChange={e=>onChange({...p,fireRouteClear:e.target.value==='unknown'?null:e.target.value==='yes'})}><option value="unknown">Unknown · no route layout</option><option value="yes">Assume clear</option><option value="no">Not clear</option></select><small>Never establishes certified access</small></label>
        </div>
      </details>
      <div className="proposal-footer"><span>Blank inputs stay UNKNOWN. No value is silently replaced with zero.</span><button className="text-button" onClick={()=>{const profile=supportedUse(p.use)?USE_PROFILES[p.use]:USE_PROFILES['collective-residential'];onChange({...DEFAULT_PROPOSAL,use:p.use,gfa:profile.targetGfa,largestFloorArea:profile.targetGfa/profile.aStoreys,height:profile.aStoreys*profile.floorHeight,storeys:profile.aStoreys,floorHeight:profile.floorHeight,operatingArea:p.use==='small-office'?300:null,externalOperatingArea:p.externalOperatingArea});}}>Reset building schedule</button></div>
    </div>
    <div className="reg-summary" aria-live="polite"><strong>{report?`${report.counts.PASS} PASS · ${report.counts.FAIL} FAIL · ${report.counts.UNKNOWN} UNKNOWN · ${report.counts['NOT APPLICABLE']} NOT APPLICABLE`:'Recalculating current inputs…'}</strong><span>Any applicable UNKNOWN blocks overall PASS. A known failure takes priority.</span></div>
    <div className="rule-grid">{report?.rules.map(rule=><RuleCard key={rule.id} rule={rule}/>)}</div>
    <p className="reg-version">Rule set {report?.version??`y5-10-${REVIEW_DATE}-phase3`} · source review has stated limits · no legal approval or certification.</p>
  </section>;
}

export function RuleCard({rule:r,prefix=''}:{rule:RuleResult;prefix?:string}){
  return <article className={`rule-card ${statusClass(r.status)}`} data-testid={`${prefix}rule-${r.id}`}>
    <div className="rule-heading"><h3>{r.title}</h3><span className={`rule-status ${statusClass(r.status)}`}>{r.status}</span></div>
    <p className="rule-calculation">{r.calculation}</p><p>{r.explanation}</p>
    <details><summary>Applicability, assumptions & legal text</summary><p>{r.applicability}</p><p><strong>Confidence:</strong> {r.confidence}</p><ul>{r.assumptions.map(a=><li key={a}>{a}</li>)}</ul>{r.sources.map(s=><div className="legal-source" key={s.id}><a href={s.url} target="_blank" rel="noreferrer">{s.title} · {s.clause} ↗</a><p lang="th">{s.thaiExcerpt}</p><small>Published: {s.published??'not established'}. {s.commencement}</small><p>{s.amendmentReview}</p></div>)}</details>
  </article>;
}
