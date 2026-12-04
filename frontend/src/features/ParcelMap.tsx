import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { type GeoJSONSource, type RasterTileSource, type Map as LibreMap } from 'maplibre-gl';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode, TerraDrawRenderMode } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import type { FeatureCollection, LineString } from 'geojson';
import roadsData from '../data/roads-osm.geojson.json';
import { normalizePoints, polygonFeature, roadPoints, toLngLat, toMetres, validateParcel, type Point, type RoadConflict } from '../domain/geometry';
import 'maplibre-gl/dist/maplibre-gl.css';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { SpatialLayer } from './SpatialLayer';
import type {SpatialView} from '../domain/spatial/model';
import type { SpatialReport } from '../domain/spatial/engine';

// Same-origin worker: no CDN dependency when live services are unavailable.
maplibregl.setWorkerUrl(mapWorkerUrl);

export type EditorMode = 'select' | 'polygon' | 'frontage';
type Props = {
  spatial: SpatialReport|null;
  view: SpatialView;
  context:boolean;
  cameraRevision:number;
  conservative:boolean;
  points: Point[];
  frontage: number | null;
  width: number;
  mode: EditorMode;
  externalRevision: number;
  valid: boolean;
  roadConflicts: RoadConflict[];
  basemap: boolean;
  focus: 'parcel';
  focusRevision: number;
  onChange: (points: Point[]) => void;
  onFrontage: (edge: number) => void;
  onFinish: () => void;
};
const roads = roadsData as FeatureCollection<LineString>;
const empty = { type: 'FeatureCollection' as const, features: [] };

function fitParcel(map: LibreMap, points: Point[], pitched=false) {
  const bounds = new maplibregl.LngLatBounds();
  points.filter(p => p.every(Number.isFinite)).forEach(point => bounds.extend(toLngLat(point)));
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 105, maxZoom: 18.2, duration: 500, pitch:pitched?55:0,bearing:pitched?-25:0 });
}

export default function ParcelMap(props: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const draw = useRef<TerraDraw | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const syncing = useRef(false);
  const [ready, setReady] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [tileFailed, setTileFailed] = useState(false);
  const retryBasemap=useRef<()=>void>(()=>{});
  const spatialLayer=useRef<SpatialLayer|null>(null);
  const [threeFailed,setThreeFailed]=useState(false);
  const [threeLoading,setThreeLoading]=useState(false);

  function syncDrawing() {
    const editor = draw.current;
    if (!editor) return;
    syncing.current = true;
    editor.clear();
    // External coordinate edits can arrive before the worker result. Use the
    // same validator here once, rather than installing stale draw handles.
    if (validateParcel(latest.current.points).valid) {
      const feature = polygonFeature(latest.current.points);
      // Terra Draw requires coordinates to match adapter precision. Keep the
      // canonical UTM points untouched until the user actually edits them.
      feature.geometry.coordinates = feature.geometry.coordinates.map(ring => ring.map(point => point.map(value => Number(value.toFixed(9)))));
      const id = editor.getFeatureId();
      const added = editor.addFeatures([{ ...feature, id, properties: { mode: 'polygon' } }]);
      if (added.some(result => !result.valid)) {
        setFallback(true);
        syncing.current = false;
        return;
      }
      editor.setMode('select');
      editor.selectFeature(id);
    }
    const desired = latest.current.view!=='plan'||latest.current.mode === 'frontage' ? 'render' : latest.current.mode;
    if (editor.getMode() !== desired) editor.setMode(desired);
    syncing.current = false;
  }

  useEffect(() => {
    let active = true;
    let instance: LibreMap;
    try {
      // MapLibre 6 starts its pool asynchronously. Probe the same-origin
      // worker constructor synchronously so a policy rejection takes the SVG
      // fallback before MapLibre can produce unhandled pool rejections.
      const probe=new Worker(mapWorkerUrl,{type:'module'});probe.terminate();
      instance = new maplibregl.Map({
        container: container.current!,
        center: toLngLat([667640, 1531025]), zoom: 17.3, maxZoom: 20,
        attributionControl: false,
        style: {
          version: 8,
          sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' } },
          layers: [
            { id: 'background', type: 'background', paint: { 'background-color': '#e9e9df' } },
            { id: 'basemap', type: 'raster', source: 'osm', layout: { visibility: latest.current.basemap ? 'visible' : 'none' }, paint: { 'raster-opacity': 0.66, 'raster-saturation': -0.8 } },
          ],
        },
      });
    } catch {
      setFallback(true);
      return;
    }
    map.current = instance;
    // A successful retry must have no intervening tile errors. One successful
    // tile must not hide a partial outage. Keep the warning during retries.
    let attemptFailed=false,attemptSucceeded=false;
    retryBasemap.current=()=>{
      if(!active||!latest.current.basemap)return;
      attemptFailed=false;attemptSucceeded=false;
      (instance.getSource('osm') as RasterTileSource|undefined)?.setTiles(['https://tile.openstreetmap.org/{z}/{x}/{y}.png']);
    };
    const online=()=>retryBasemap.current();
    window.addEventListener('online',online);
    instance.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
    instance.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    instance.on('error', event => {
      if (active&&'sourceId' in event && event.sourceId === 'osm') {attemptFailed=true;setTileFailed(true);}
    });
    instance.on('sourcedata',event=>{
      if(!active||event.sourceId!=='osm')return;
      // MapLibre 6 tile events omit sourceDataType; 'content' belongs to
      // TileJSON changes. Require an actual successful tile and completion.
      if(event.tile?.state==='loaded')attemptSucceeded=true;
      if(event.isSourceLoaded&&attemptSucceeded&&!attemptFailed)setTileFailed(false);
    });
    instance.getCanvas().addEventListener('webglcontextlost', () => { if (active) setFallback(true); });
    instance.on('load', () => {
      if (!active) return;
      instance.addSource('roads', { type: 'geojson', data: roads });
      instance.addLayer({ id: 'road-casing', type: 'line', source: 'roads', paint: { 'line-color': '#a5aaa7', 'line-width': 5, 'line-opacity': 0.65 } });
      instance.addLayer({ id: 'road-line', type: 'line', source: 'roads', paint: { 'line-color': '#fbfaf6', 'line-width': 2 } });
      instance.addSource('road-conflicts',{type:'geojson',data:empty});
      instance.addLayer({id:'road-conflict-lines',type:'line',source:'road-conflicts',paint:{'line-color':'#b44b40','line-width':4,'line-opacity':0.85,'line-dasharray':[3,2]}});
      instance.addSource('parcel', { type: 'geojson', data: empty });
      instance.addLayer({ id: 'parcel-fill', type: 'fill', source: 'parcel', paint: { 'fill-color': '#336d99', 'fill-opacity': 0.18 } });
      instance.addLayer({ id: 'parcel-line', type: 'line', source: 'parcel', paint: { 'line-color': '#336d99', 'line-width': 2 } });
      instance.addSource('assumed-road', { type: 'geojson', data: empty });
      instance.addLayer({ id: 'assumed-road-fill', type: 'fill', source: 'assumed-road', paint: { 'fill-color': '#d28b25', 'fill-opacity': 0.22 } });
      instance.addLayer({ id: 'assumed-road-line', type: 'line', source: 'assumed-road', paint: { 'line-color': '#b87517', 'line-width': 2, 'line-dasharray': [3, 2] } });
      instance.addSource('frontage', { type: 'geojson', data: empty });
      instance.addLayer({ id: 'frontage-line', type: 'line', source: 'frontage', paint: { 'line-color': '#e8a43b', 'line-width': 5 } });
      const editor = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map: instance, coordinatePrecision: 9 }),
        modes: [
          new TerraDrawPolygonMode({ styles: { fillColor: '#336d99', fillOpacity: 0.08, outlineColor: '#336d99', outlineWidth: 2 } }),
          new TerraDrawSelectMode({
            flags: { polygon: { feature: { draggable: true, coordinates: { draggable: true, deletable: true, midpoints: true } } } },
            styles: { selectedPolygonColor: '#336d99', selectedPolygonFillOpacity: 0.04, selectedPolygonOutlineColor: '#336d99', selectedPointColor: '#ffffff', selectedPointOutlineColor: '#336d99', selectedPointWidth: 6, selectedPointOutlineWidth: 2 },
          }),
          new TerraDrawRenderMode({ modeName: 'render', styles: {} }),
        ],
      });
      editor.start();
      draw.current = editor;
      const emit = () => {
        if (syncing.current) return;
        const features = editor.getSnapshot().filter(f => f.geometry.type === 'Polygon' && f.properties.mode === 'polygon');
        const feature = features.at(-1);
        if (!feature || feature.geometry.type !== 'Polygon' || feature.geometry.coordinates[0].length < 4) return;
        const next = normalizePoints(feature.geometry.coordinates[0].map(toMetres));
        const previous = latest.current.points;
        // Selection/style updates also emit "update". Do not invalidate
        // frontage or create history for a projection round trip alone.
        if (next.length === previous.length && next.every((p, i) => Math.hypot(p[0]-previous[i][0],p[1]-previous[i][1]) < 0.001)) return;
        latest.current.onChange(next);
      };
      editor.on('change', (_ids, type) => { if (type === 'update' && editor.getMode() === 'select') emit(); });
      editor.on('finish', () => { if (syncing.current) return; emit(); latest.current.onFinish(); });
      syncDrawing();
      fitParcel(instance, latest.current.points);
      setReady(true);
      instance.getCanvas().addEventListener('click', event => {
        if (latest.current.mode !== 'frontage'||latest.current.view!=='plan') return;
        const bounds = instance.getCanvas().getBoundingClientRect();
        const pointer = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
        let closest = -1, distance = 24;
        latest.current.points.forEach((point, index, points) => {
          const a = instance.project(toLngLat(point)), b = instance.project(toLngLat(points[(index + 1) % points.length]));
          const dx = b.x - a.x, dy = b.y - a.y;
          const t = Math.max(0, Math.min(1, ((pointer.x - a.x) * dx + (pointer.y - a.y) * dy) / (dx * dx + dy * dy)));
          const d = Math.hypot(pointer.x - a.x - t * dx, pointer.y - a.y - t * dy);
          if (d < distance) { closest = index; distance = d; }
        });
        if (closest >= 0) latest.current.onFrontage(closest);
      });
    });
    return () => { active = false; window.removeEventListener('online',online);retryBasemap.current=()=>{};draw.current?.stop(); draw.current = null; instance.remove(); map.current = null; spatialLayer.current=null; };
  }, []);

  useEffect(() => { if (ready) syncDrawing(); }, [ready, props.externalRevision]);
  useEffect(() => {
    const editor = draw.current;
    if (!ready || !editor) return;
    const desired = props.view!=='plan'||props.mode === 'frontage' ? 'render' : props.mode;
    syncing.current = true;
    if (editor.getMode() !== desired) editor.setMode(desired);
    if (desired === 'select') {
      const feature = editor.getSnapshot().find(f => f.geometry.type === 'Polygon' && f.properties.mode === 'polygon');
      if (feature?.id !== undefined) editor.selectFeature(feature.id);
    }
    syncing.current = false;
  }, [ready, props.mode,props.view]);
  useEffect(()=>{
    if(!ready||!map.current)return;
    let cancelled=false;
    if(props.view==='plan'){
      if(map.current.getLayer('canonical-three'))map.current.removeLayer('canonical-three');
      spatialLayer.current=null;setThreeLoading(false);return;
    }
    async function render(){
      try{
        if(!spatialLayer.current){
          setThreeLoading(true);
          const {SpatialLayer}=await import('./SpatialLayer');
          if(cancelled||!map.current)return;
          const layer=new SpatialLayer(()=>setThreeFailed(true));spatialLayer.current=layer;map.current.addLayer(layer);
        }
        if(!cancelled){spatialLayer.current.update(props.spatial,props.view,props.context,props.points,props.conservative);setThreeLoading(false);}
      }catch{if(!cancelled){setThreeFailed(true);setThreeLoading(false);}}
    }
    void render();return ()=>{cancelled=true;};
  },[ready,props.spatial,props.view,props.context,props.points,props.conservative]);
  useEffect(()=>{
    if(!ready||!map.current)return;
    fitParcel(map.current,props.points,props.view!=='plan');
  },[ready,props.view,props.cameraRevision]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const instance = map.current;
    const renderable = props.points.length >= 3 && props.points.every(p => p.every(Number.isFinite) && p[0] >= 100000 && p[0] <= 900000 && p[1] >= 0 && p[1] <= 10000000);
    (instance.getSource('parcel') as GeoJSONSource).setData(renderable ? polygonFeature(props.points) : empty);
    instance.setPaintProperty('parcel-line', 'line-color', props.valid ? '#336d99' : '#b54c43');
    instance.setPaintProperty('parcel-fill', 'fill-color', props.valid ? '#336d99' : '#b54c43');
    const road = props.valid ? roadPoints(props.points, props.frontage, props.width) : [];
    const conflictIds=new Set(props.roadConflicts.map(r=>r.id));
    (instance.getSource('road-conflicts') as GeoJSONSource).setData({type:'FeatureCollection',features:roads.features.filter(r=>conflictIds.has(String(r.id)))});
    (instance.getSource('assumed-road') as GeoJSONSource).setData(road.length ? polygonFeature(road) : empty);
    (instance.getSource('frontage') as GeoJSONSource).setData(props.valid && props.frontage !== null ? {
      type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [toLngLat(props.points[props.frontage]), toLngLat(props.points[(props.frontage + 1) % props.points.length])] },
    } : empty);
  }, [ready, props.points, props.frontage, props.width, props.valid, props.roadConflicts]);
  useEffect(() => {
    if (ready) {map.current?.setLayoutProperty('basemap', 'visibility', props.basemap ? 'visible' : 'none');if(props.basemap&&tileFailed)retryBasemap.current();}
  }, [ready, props.basemap]);
  useEffect(() => {
    if (!ready || !map.current) return;
    fitParcel(map.current, props.points);
  }, [ready, props.focusRevision, props.focus]);

  return <>
    <div ref={container} className="map-canvas" aria-label="Interactive Bangkok parcel map" data-testid="map" data-ready={ready} />
    {fallback && <div className="map-fallback"><LocalMap points={props.points} frontage={props.frontage} width={props.width} /><span>WebGL unavailable. Use the coordinate editor below to edit the local map.</span></div>}
    {threeFailed&&!fallback&&<div className="offline-note" role="status">3D unavailable · measured SVG plans, schedules and checklists remain available below.</div>}
    {threeLoading&&!fallback&&<div className="offline-note" role="status">Loading local 3D renderer…</div>}
    {!fallback && !ready && <div className="map-loading">Opening the map…</div>}
    {(tileFailed || !props.basemap) && !fallback && <div className="offline-note" role="status">{props.basemap ? 'Basemap unavailable' : 'Local map mode'} · cached OSM context & editing remain available; zoning UNKNOWN {props.basemap&&<button className="text-button" onClick={()=>retryBasemap.current()}>Retry basemap</button>}</div>}
  </>;
}

function LocalMap({ points, frontage, width }: Pick<Props, 'points' | 'frontage' | 'width'>) {
  const project = (p: Point) => `${(p[0] - 667440) * 2},${500 - (p[1] - 1530900) * 2}`;
  return <svg viewBox="0 0 800 500" aria-label="Local projected map">
    <rect width="800" height="500" fill="#ecebdd" />
    {roads.features.map(f => <polyline key={String(f.id)} points={f.geometry.coordinates.map(p => project(toMetres(p))).join(' ')} fill="none" stroke="#b4b8b1" strokeWidth="4" />)}
    <polygon points={roadPoints(points, frontage, width).map(project).join(' ')} fill="#d9a14b55" stroke="#b87517" strokeDasharray="7 5" />
    <polygon points={points.map(project).join(' ')} fill="#336d9933" stroke="#336d99" strokeWidth="2" />
    <text x="28" y="35" fill="#183d36">N ↑ · EPSG:32647 · local snapshot</text>
  </svg>;
}
