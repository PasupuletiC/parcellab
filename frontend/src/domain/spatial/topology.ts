import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js';
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js';
import type { Point } from '../geometry';

// All operations and persisted results are metres in EPSG:32647. GeoJSON here
// is a geometry container, NEVER geographic coordinates for MapLibre.
export type Surface = { type:'MultiPolygon'; coordinates:Point[][][] };
const reader=new GeoJSONReader(new GeometryFactory());
const shapes=new WeakMap<Surface,ReturnType<GeoJSONReader['read']>>();
const areas=new WeakMap<Surface,number>();
const writer=new GeoJSONWriter();
export const EMPTY:Surface={type:'MultiPolygon',coordinates:[]};
export const close=(p:Point[]) => [...p,p[0]];
export const polygon=(points:Point[]):Surface=>({type:'MultiPolygon',coordinates:[[close(points)]]});
export const shape=(s:Surface)=>{let g=shapes.get(s);if(!g){g=reader.read(s);shapes.set(s,g);}return g;};
export function surface(g:ReturnType<typeof shape>):Surface {
  if(g.isEmpty())return EMPTY;
  const json=writer.write(g) as unknown as {type:string;coordinates:Point[][]|Point[][][];geometries?:unknown[]};
  if(json.type==='Polygon')return {type:'MultiPolygon',coordinates:[json.coordinates as Point[][]]};
  if(json.type==='MultiPolygon')return json as Surface;
  const parts:Point[][][]=[];
  for(let i=0;i<g.getNumGeometries();i++){
    const child=g.getGeometryN(i);
    if(child.getGeometryType()==='Polygon')parts.push(...surface(child).coordinates);
  }
  return {type:'MultiPolygon',coordinates:parts};
}
export const area=(s:Surface)=>{let value=areas.get(s);if(value===undefined){value=shape(s).getArea() as number;areas.set(s,value);}return value;};
export const intersect=(a:Surface,b:Surface)=>surface(OverlayOp.intersection(shape(a),shape(b)));
export const difference=(a:Surface,b:Surface)=>surface(OverlayOp.difference(shape(a),shape(b)));
export const union=(a:Surface,b:Surface)=>surface(OverlayOp.union(shape(a),shape(b)));
export const buffer=(s:Surface,d:number)=>surface(BufferOp.bufferOp(shape(s),d,8));
export const line=(p:Point[])=>reader.read({type:'LineString',coordinates:p});
export const corridor=(p:Point[],d:number,squareEnds=false)=>surface(BufferOp.bufferOp(line(p),d,8,squareEnds?BufferOp.CAP_SQUARE:BufferOp.CAP_ROUND));
export const clearance=(s:Surface,p:Point[])=>DistanceOp.distance(shape(s),line(p)) as number;
export const largest=(s:Surface):Surface=>s.coordinates.reduce((best,p)=>area({type:'MultiPolygon',coordinates:[p]})>area(best)?{type:'MultiPolygon',coordinates:[p]}:best,EMPTY);
export function bounds(s:Surface){
  const points=s.coordinates.flat(2);
  return {minX:Math.min(...points.map(p=>p[0])),maxX:Math.max(...points.map(p=>p[0])),minY:Math.min(...points.map(p=>p[1])),maxY:Math.max(...points.map(p=>p[1]))};
}
/** Monotone half-plane area cut. Retains holes and every disconnected garden. */
export function takeArea(s:Surface,target:number):Surface {
  if(target<=0||!s.coordinates.length)return EMPTY;
  if(target>=area(s))return s;
  const b=bounds(s);let lo=b.minY,hi=b.maxY,result=s;
  for(let i=0;i<30;i++){
    const y=(lo+hi)/2;
    const candidate=intersect(s,polygon([[b.minX-1,b.minY-1],[b.maxX+1,b.minY-1],[b.maxX+1,y],[b.minX-1,y]]));
    if(area(candidate)<target)lo=y;else {hi=y;result=candidate;}
  }
  return result;
}
/** Inset one connected component to a requested footprint, never scale it
 * across concavities or holes. Loss of components is explicit for one building. */
export function fitFootprint(s:Surface,target:number):Surface {
  const component=largest(s);
  if(area(component)<=target)return component;
  const b=bounds(component);let lo=0,hi=Math.hypot(b.maxX-b.minX,b.maxY-b.minY),result=EMPTY;
  for(let i=0;i<28;i++){
    const d=(lo+hi)/2, candidate=largest(buffer(component,-d));
    if(area(candidate)>target)lo=d;else {hi=d;result=candidate;}
  }
  return result;
}
