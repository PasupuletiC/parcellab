import { useEffect, useMemo, useRef, useState } from 'react';
import ParcelMap, { type EditorMode } from './features/ParcelMap';
import { SEED, edgeLength, normalizePoints, parseCoordinates, type Point, type ValidationResult } from './domain/geometry';
import { evidence, legalSources } from './data/evidence';
import { useFeasibility } from './features/useFeasibility';
import FeasibilityPanel from './features/FeasibilityPanel';
import { DEFAULT_PROPOSAL, type Proposal } from './domain/regulations/types';
import { DEFAULT_DESIGN } from './domain/spatial/model';
import SpatialPanel from './features/SpatialPanel';
import type { SpatialView } from './domain/spatial/model';
import {aggregate} from './domain/regulations/calculations';
import {USE_PROFILES,type SupportedUse} from './domain/regulations/profiles';

const format = (n: number, digits = 0) => n.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const letter = (i: number) => i < 26 ? String.fromCharCode(65 + i) : `V${i + 1}`;
const coordinateText = (points: Point[]) => points.map(p => p.map(v => v.toFixed(3)).join(', ')).join('\n');

export default function App() {
  const [points, setPoints] = useState<Point[]>(SEED);
  const [frontage, setFrontage] = useState<number | null>(0);
  const [width, setWidth] = useState(16);
  const [mode, setMode] = useState<EditorMode>('select');
  const [externalRevision, setExternalRevision] = useState(0);
  const [focus, setFocus] = useState<'parcel'>('parcel');
  const [focusRevision, setFocusRevision] = useState(0);
  const [basemap, setBasemap] = useState(true);
  const [text, setText] = useState(coordinateText(SEED));
  const [parseError, setParseError] = useState('');
  const [notice, setNotice] = useState('Approved starting scenario loaded.');
  const [history, setHistory] = useState<Point[][]>([]);
  const [proposal,setProposal] = useState<Proposal>({...DEFAULT_PROPOSAL});
  const [design,setDesign]=useState({...DEFAULT_DESIGN});
  const [view,setView]=useState<SpatialView>('plan');
  const [context,setContext]=useState(true);
  const [cameraRevision,setCameraRevision]=useState(0);
  const [referenceOpen,setReferenceOpen]=useState(false);
  const [conservative,setConservative]=useState(false);
  const scenarioInput=useMemo(()=>({points,frontage,roadWidth:width,proposal,design}),[points,frontage,width,proposal,design]);
  const report=useFeasibility(scenarioInput);
  const geometrySnapshot=useRef<{points:Point[];result:ValidationResult}|null>(null);
  if(report&&geometrySnapshot.current?.points!==points)geometrySnapshot.current={points,result:report.geometry};
  // Validity is independent of GFA/storeys. Retain it only for identical
  // points; measured designs/compliance still clear while recalculating.
  const result=geometrySnapshot.current?.points===points?geometrySnapshot.current.result:null;
  const valid = result?.valid === true;
  const measuredStatus=!report?'CALCULATING':report.spatial.alternatives.length?aggregate(report.spatial.alternatives.map(d=>d.report.overall)):valid?'UNAVAILABLE':'FAIL';
  const selectedDesign=report?.spatial.alternatives.find(d=>d.id===view);
  const changeUse=(use:SupportedUse)=>{
    const profile=USE_PROFILES[use];
    setProposal({...DEFAULT_PROPOSAL,use,gfa:profile.targetGfa,largestFloorArea:profile.targetGfa/profile.aStoreys,height:profile.aStoreys*profile.floorHeight,storeys:profile.aStoreys,floorHeight:profile.floorHeight,operatingArea:use==='small-office'?profile.targetGfa:null,externalOperatingArea:use==='small-office'?0:null});
    setDesign({...DEFAULT_DESIGN,targetGfa:profile.targetGfa,aStoreys:profile.aStoreys,bStoreys:profile.bStoreys,floorHeight:profile.floorHeight});
    setNotice('Building type changed; bounded design defaults loaded. Legal access and unresolved controls remain UNKNOWN.');
  };
  useEffect(() => setText(coordinateText(points)), [points]);

  const update = (next: Point[], external = false) => {
    setHistory(old => [...old.slice(-19), points]);
    setPoints(normalizePoints(next));
    setFrontage(null);
    setParseError('');
    setNotice('Boundary changed. Select a frontage edge again; access remains hypothetical.');
    if (external) { setExternalRevision(r => r + 1); setMode('select'); }
  };
  const reset = () => {
    setHistory(old => [...old.slice(-19), points]);
    setPoints(SEED); setFrontage(0); setWidth(16); setMode('select');setView('plan');
    setExternalRevision(r => r + 1); setFocus('parcel'); setFocusRevision(r => r + 1);
    setParseError(''); setNotice('Reset to the approved synthetic 80 × 50 m scenario.');
  };
  const selectFrontage = (index: number) => {
    if (!valid) return;
    setFrontage(index); setMode('select');
    setNotice(`Edge ${letter(index)}–${letter((index + 1) % points.length)} selected. Road width and legal access are assumptions.`);
  };

  return <div className="app-shell">
    <header className="site-header">
      <a className="brand" href="#" aria-label="ParcelLab home"><span className="brand-mark"><svg viewBox="0 0 28 28" fill="none"><path d="M4 9 15 4l9 5-11 5L4 9Zm0 5 9 5 11-5M4 19l9 5 11-5" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg></span>Parcel<span className="brand-light">Lab</span><span className="brand-location">BANGKOK</span></a>
      <nav aria-label="Workspace navigation"><span className="phase-pill"><i /> SYNTHETIC FALLBACK</span><a href="#evidence">Sources & assumptions <span aria-hidden="true">↗</span></a></nav>
    </header>

    <main data-calculation-ms={report?.calculationMs}>
      <div className="intro">
        <div><div className="eyebrow"><span /> ASSUMED BANGKOK Y.5-10 RULE PROFILE</div><h1>Explore a fictional site.</h1><p>Draw a boundary and compare conditional designs. Geographic zoning and<br className="desktop-break"/> full-parcel containment are UNKNOWN; no authoritative boundary is included.</p></div>
        <nav className="workflow" aria-label="Project progress"><a href="#parcel"><b>01</b> Define Parcel</a><a href="#scenario-inputs"><b>02</b> Test Feasibility</a><a href="#comparison"><b>03</b> Compare Designs</a></nav>
      </div>

      <div className="scenario-banner"><span className="banner-symbol" aria-hidden="true">◇</span><div><strong>Synthetic-only fallback · assumed Y.5-10 rules</strong><span>Actual zoning: UNKNOWN. Containment: UNKNOWN. Boundary, road frontage and access are hypothetical. No property rights or development approval verified.</span></div><span className="banner-tag">NO ZONING VERIFICATION</span></div>

      <div id="parcel" className="workspace">
        <section className="map-panel" aria-label="Parcel workspace">
          <div className="map-toolbar">
            <div className="tool-group" role="group" aria-label="Map editing tools">
              <button className={mode === 'select' ? 'tool active' : 'tool'} onClick={() => {setView('plan');setMode('select');}} aria-pressed={mode === 'select'}><span aria-hidden="true">↖</span> Edit boundary</button>
              <button className={mode === 'polygon' ? 'tool active' : 'tool'} onClick={() => {setView('plan'); setMode('polygon'); setNotice('Click to add vertices. Click the first vertex to finish. Your existing parcel stays until the new one is completed.'); }} aria-pressed={mode === 'polygon'}><span aria-hidden="true">⬡</span> Draw new</button>
              <button className={mode === 'frontage' ? 'tool active' : 'tool'} disabled={!valid} onClick={() => {setView('plan');setMode('frontage');}} aria-pressed={mode === 'frontage'}><span aria-hidden="true">▰</span> Frontage</button>
            </div>
            <button className="icon-button" onClick={reset} aria-label="Reset to approved parcel" title="Reset approved parcel">↺</button>
          </div>
          <div className="map-stage">
            <ParcelMap spatial={report?.spatial??null} view={view} context={context} cameraRevision={cameraRevision} conservative={conservative} points={points} frontage={frontage} width={width} mode={mode} externalRevision={externalRevision} valid={valid} roadConflicts={result?.roadConflicts??[]} basemap={basemap} focus={focus} focusRevision={focusRevision} onChange={p => update(p)} onFrontage={selectFrontage} onFinish={() => { setMode('select'); setExternalRevision(r => r + 1); }} />
            <div className="map-location"><span className="location-dot"/><div><strong>OSM map context</strong><span>Coordinate location ≠ zoning evidence</span></div></div>
            {view!=='plan'&&<div className="massing-label" role="status"><span>{proposal.use==='unsupported'?'Unsupported use':USE_PROFILES[proposal.use].label} · </span>{!report?'Calculating current scenario…':view==='envelope'?`Conditional envelope · ${format(design.scenarioCap,1)} m scenario cap · ${conservative?'conservative prism':report.spatial.envelopeMode}`:selectedDesign?.available?`Design ${view} · ${format(selectedDesign.gfa)} m² GFA · ${format(selectedDesign.height!,1)} m · ${selectedDesign.storeys} floors`:`Design ${view} · no building generated`}</div>}
            <div className="map-view-controls"><button onClick={() => { setFocus('parcel'); setFocusRevision(r => r + 1); }}>◎ Parcel</button></div>
            <div className="map-instruction">{view!=='plan'?'Conditional synthetic massing · right-drag to orbit · scroll to zoom':mode === 'polygon' ? 'Click to draw · click the first point to finish · Esc to cancel' : mode === 'frontage' ? 'Click a boundary edge to set hypothetical frontage' : 'Drag the blue vertices to edit · drag a midpoint to add a vertex'}</div>
          </div>
          <div className="spatial-map-controls" role="group" aria-label="3D map controls">{(['plan','envelope','A','B'] as const).map(v=><button key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v==='plan'?'2D':v==='envelope'?'Envelope':`Design ${v}`}</button>)}<button onClick={()=>setCameraRevision(r=>r+1)}>Reset camera</button><label><input type="checkbox" checked={context} onChange={e=>setContext(e.target.checked)}/> Surroundings</label></div>
          {view==='envelope'&&<label className="envelope-switch"><input type="checkbox" checked={conservative} onChange={e=>setConservative(e.target.checked)}/> Show conservative full-height prism instead of stepped road envelope</label>}
          {view!=='plan'&&<p className="three-instruction">Three.js + MapLibre · right-drag or Ctrl-drag to orbit · scroll/pinch to zoom · drag to pan. Return to 2D to edit vertices. Muted context heights may be estimated; red reserves are assumed.</p>}
          <div className="map-legend"><span><i className="legend-parcel"/>Synthetic parcel</span><span><i className="legend-road"/>Hypothetical road</span><span><i className="legend-real"/>Mapped roads · OSM</span><span>Zoning / containment: UNKNOWN</span></div>
          {view!=='plan'&&<div className="map-legend three-legend"><span><i style={{background:'#5c999055',border:'1px solid #315f58'}}/>Conditional envelope</span><span><i style={{background:view==='B'?'#916c4e':'#447f9b'}}/>Generated floors</span><span><i style={{background:'#718b49'}}/>Assumed planting</span><span><i style={{background:'#b44b4070'}}/>Assumed road reserves</span><span><i style={{background:'#b4b8af'}}/>Real OSM footprints · height estimated 6 m</span></div>}
          <div className="map-footer"><label><input type="checkbox" checked={basemap} onChange={e => setBasemap(e.target.checked)} /> Online basemap</label><span>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · zoning UNKNOWN</span></div>
          {!!result?.roadConflicts?.length && <div className="road-conflict-warning" role="status" data-testid="road-conflict-warning"><strong>Potential spatial conflict: {result.roadConflicts.length} mapped roads intersect or touch this synthetic parcel.</strong><p>Red lines are cached OSM centrelines, not verified legal road boundaries. No ownership or access rights are established. Check these conflicts before treating any hypothetical building as spatially feasible.</p><details><summary>Intersecting mapped-road identifiers</summary><ul>{result.roadConflicts.map(r=><li key={r.id}>{r.id} · {r.name} · {r.kind}</li>)}</ul></details></div>}
        </section>

        <aside className="inspector" aria-label="Scenario details">
          <section className="card site-card"><div className="card-heading"><span className="eyebrow">YOUR SYNTHETIC PARCEL</span><span className="small-tag">S–001</span></div><div className="area-value" data-testid="site-area">{result?.area != null ? format(result.area, 1) : '—'}<span>m²</span></div><div className="area-caption">Projected site area · EPSG:32647</div>
            <div className={valid ? 'validation-status valid' : 'validation-status invalid'} role="status">{!result ? '◌ Checking geometry…' : valid ? '✓ Geometry valid · zoning UNKNOWN' : '⚠ Geometry needs attention'}</div>
            {result && !valid && <ul className="validation-issues">{result.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
            <dl className="site-facts"><div><dt>Assumed rule profile</dt><dd>Y.5-10 <span className="orange-dot"/></dd></div><div><dt>Actual zoning</dt><dd data-testid="geographic-zoning">UNKNOWN</dd></div><div><dt>Containment</dt><dd data-testid="geographic-containment">UNKNOWN</dd></div><div><dt>Boundary vertices</dt><dd>{points.length}</dd></div><div><dt>Perimeter</dt><dd>{result?.perimeter != null ? `${format(result.perimeter, 1)} m` : '—'}</dd></div></dl>
            <p className="microcopy">Engineering polygon validity only. No geographic zoning identification or containment check is performed. This is not a cadastral parcel or a certified planning determination.</p>
          </section>

          <section className="card access-card"><div className="card-heading"><h2>Development scenario</h2><span className="assumption-tag">ASSUMED</span></div>
            <label className="field-label" htmlFor="building-type">Building type</label><select id="building-type" value={proposal.use} onChange={e=>changeUse(e.target.value as SupportedUse)}>{Object.entries(USE_PROFILES).map(([key,profile])=><option key={key} value={key}>{profile.label}</option>)}</select>
            <p className="microcopy">{proposal.use==='detached-house'?'One detached dwelling, ≤300 m² GFA; no subdivision or solid-wall consent exemption.':proposal.use==='small-office'?'Pure office, ≤300 m² operating area. Every generated floor counts as activity; external associated uses are added separately.':'One collective-residential building; original reviewed scenario.'} Other applicable approvals remain UNKNOWN.</p>
            {proposal.use==='small-office'&&<label className="field-label">External associated office activity (m²; assumed)<input aria-label="External office operating area" type="number" min="0" step="1" value={proposal.externalOperatingArea??''} onChange={e=>setProposal({...proposal,externalOperatingArea:e.target.value===''?null:Number(e.target.value)})}/><small>Uncovered activity area is declared, not spatially allocated; missing evidence remains UNKNOWN.</small></label>}
            <label className="field-label" htmlFor="frontage">Road frontage</label><select id="frontage" value={frontage ?? ''} disabled={!valid} onChange={e => { if (e.target.value === '') setFrontage(null); else selectFrontage(Number(e.target.value)); }}><option value="">Select a boundary edge</option>{points.map((_, i) => <option key={i} value={i}>Edge {letter(i)}–{letter((i + 1) % points.length)} · {format(edgeLength(points, i), 1)} m</option>)}</select>
            <div className="width-label"><label className="field-label" htmlFor="road-width">Hypothetical road width</label><span>m</span></div><input id="road-width" type="number" min="1" max="60" step="0.5" value={width} onChange={e => { const next = Number(e.target.value); if (Number.isFinite(next) && next >= 1 && next <= 60) setWidth(next); }} />
            <div className="assumed-access"><span aria-hidden="true">↳</span><p>Continuous legal access is <strong>assumed, not verified</strong>. The amber road is fictional; mapped grey roads do not prove access.</p></div>
          </section>

          <section className="legal-status"><div><span className="unknown-dot"/> LEGAL FEASIBILITY <strong data-testid="primary-status">{measuredStatus}</strong></div><p>Primary result from measured designs A and B. FAIL takes precedence; applicable unknowns block overall PASS. Legal access, road conflicts and additional controls remain unresolved.</p><a className="next-phase" href="#comparison">Compare measured designs & evidence <span>↓</span></a></section>
        </aside>
      </div>

      <div className="workspace-notice" role="status"><span aria-hidden="true">ⓘ</span> {notice}</div>
      <SpatialPanel report={report?.spatial??null} settings={design} onChange={setDesign} view={view} onView={v=>{setView(v);document.querySelector('.map-panel')?.scrollIntoView({behavior:'smooth',block:'start'});}} points={points} use={proposal.use}/>
      <details open={referenceOpen} onToggle={e=>setReferenceOpen(e.currentTarget.open)} className="reference-scenario"><summary>Phase 3 declared-input reference calculator · independent of measured designs</summary>
      {referenceOpen&&<div id="feasibility"><FeasibilityPanel report={report} proposal={proposal} onChange={setProposal}/></div>}
      </details>

      <div className="detail-grid">
        <section className="card coordinate-card"><div className="card-heading"><div><span className="eyebrow">PRECISE BY DESIGN</span><h2>Boundary coordinates</h2></div><span className="small-tag">EPSG:32647</span></div><p>One easting, northing pair per line, in metres. The closing vertex is automatic. This editor also works without an online basemap.</p>
          <label className="sr-only" htmlFor="coordinates">Parcel coordinates in EPSG:32647</label><textarea id="coordinates" spellCheck={false} value={text} onChange={e => setText(e.target.value)} rows={5} />
          {parseError && <p className="parse-error" role="alert">{parseError}</p>}
          <div className="coordinate-actions"><button className="primary-button" onClick={() => { try { update(parseCoordinates(text), true); } catch (e) { setParseError(e instanceof Error ? e.message : 'Invalid coordinates.'); } }}>Apply coordinates <span>↗</span></button><button className="text-button" disabled={!history.length} onClick={() => { const previous = history.at(-1)!; setPoints(previous); setHistory(history.slice(0, -1)); setFrontage(null); setExternalRevision(r => r + 1); setMode('select'); setParseError(''); setNotice('Previous boundary restored. Select frontage again.'); }}>Undo boundary</button></div>
        </section>
        <section className="card evidence-card" id="evidence"><div className="card-heading"><div><span className="eyebrow">KNOW WHAT YOU ARE SEEING</span><h2>Evidence & assumptions</h2></div><span aria-hidden="true">↗</span></div>
          <div className="evidence-row"><span className="evidence-badge assumed">ASSUMED</span><div><strong>{evidence.profile.title}</strong><p>{evidence.profile.status}</p><a href={evidence.profile.url} target="_blank" rel="noreferrer">Read statutory rule source (not geographic evidence) ↗</a></div></div>
          <div className="evidence-row"><span className="evidence-badge assumed">ASSUMED</span><div><strong>Parcel, frontage & access</strong><p>Fictional geometry and road corridor. No title, ownership or registered access rights asserted.</p></div></div>
          <div className="evidence-row"><span className="evidence-badge unknown">UNKNOWN</span><div><strong>Mapped planning overlays</strong><p>No authoritative overlay geometry is included. Retail-specific restrictions are not applied to the pure residential/office scenarios; this is no overlay clearance.</p></div></div>
          <details><summary>Source register & data licences</summary><p>{evidence.profile.status}</p><p><a href={evidence.roads.url} target="_blank" rel="noreferrer">OSM road snapshot</a> · {evidence.roads.attribution} · <a href={evidence.roads.licenceUrl} target="_blank" rel="noreferrer">ODbL</a>. {evidence.roads.licence}</p><p>Online raster tiles: OpenStreetMap, best-effort service; no prefetch or bulk download. Local roads are centrelines, not measured pavement or legal right-of-way polygons.</p>{legalSources.map(source => <div className="legal-source" key={source.title}><a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a><small>{source.clause}</small><p>{source.status}</p></div>)}</details>
        </section>
      </div>
    </main>
    <footer className="site-footer"><span>Parcel<span className="brand-light">Lab</span> <span className="footer-divider">/</span> Synthetic-only fallback</span><span>Assumed rule profile · zoning UNKNOWN · <a href="./attribution.html">Licences & attribution</a> · local release candidate only</span></footer>
  </div>;
}

