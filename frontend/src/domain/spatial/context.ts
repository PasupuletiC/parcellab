import buildings from '../../data/buildings-osm.geojson.json';
import roads from '../../data/roads-osm.geojson.json';
import { toMetres } from '../geometry';
import type { Surface } from './topology';

export function contextHeight(tags:Record<string,string>){
  const height=tags.height?.trim().match(/^(\d+(?:\.\d+)?)\s*(m)?$/);
  if(height&&Number(height[1])>0&&Number(height[1])<500)return {height:Number(height[1]),basis:'OSM height tag (not survey-certified)' as const,recorded:true};
  const levels=Number(tags['building:levels']);
  if(Number.isFinite(levels)&&levels>0&&levels<100)return {height:levels*3,basis:'Estimated: OSM levels × assumed 3 m' as const,recorded:false};
  return {height:6,basis:'Estimated: assumed 6 m; height missing' as const,recorded:false};
}
export const contextBuildings=buildings.features.map(f=>({id:f.id,tags:f.properties as Record<string,string>,...contextHeight(f.properties as Record<string,string>),geometry:{type:'MultiPolygon',coordinates:[f.geometry.coordinates.map(r=>r.map(toMetres))]} as Surface}));
export const contextRoads=roads.features.map(f=>({id:String(f.id),points:f.geometry.coordinates.map(toMetres)}));
export const contextSource=buildings.source;
