import proj4 from 'proj4';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js';
import roadsData from '../data/roads-osm.geojson.json';
import type { Feature, Polygon, Position } from 'geojson';

export type Point = [number, number];
export type ValidationResult = {
  valid: boolean;
  issues: string[];
  area: number | null;
  perimeter: number | null;
  boundaryClearance: number | null;
  vertices: number;
  roadConflicts: RoadConflict[] | null;
  zoningStatus: 'UNKNOWN';
  containmentStatus: 'UNKNOWN';
};
export type RoadConflict = { id: string; name: string; kind: 'INTERIOR' | 'BOUNDARY CONTACT' };
export const SEED: Point[] = [[667600, 1531000], [667680, 1531000], [667680, 1531050], [667600, 1531050]];
export const CRS = 'EPSG:32647';
proj4.defs(CRS, '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs');
export const toLngLat = (point: Position): Point => proj4(CRS, 'EPSG:4326', point) as Point;
export const toMetres = (point: Position): Point => proj4('EPSG:4326', CRS, point) as Point;
const reader = new GeoJSONReader(new GeometryFactory());
const mappedRoads = roadsData.features.map(feature => ({
  id: String(feature.id), name: feature.properties.name_en || feature.properties.name || String(feature.id),
  shape: reader.read({ type:'LineString', coordinates: feature.geometry.coordinates.map(toMetres) }),
}));

export function mappedRoadConflicts(points: Point[]): RoadConflict[] {
  const shape = reader.read({ type:'Polygon', coordinates:[[...points,points[0]]] });
  return mappedRoads.filter(road => RelateOp.intersects(shape,road.shape)).map(road => ({
    id:road.id, name:road.name,
    kind:RelateOp.touches(shape,road.shape) ? 'BOUNDARY CONTACT' : 'INTERIOR',
  }));
}

export function signedArea(points: Point[]): number {
  if (!points.length) return 0;
  // Translate before summation to avoid cancellation at large UTM northings.
  const [ox, oy] = points[0];
  return points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + (p[0] - ox) * (q[1] - oy) - (q[0] - ox) * (p[1] - oy);
  }, 0) / 2;
}

export function normalizePoints(points: Point[]): Point[] {
  const result = points.map(p => [...p] as Point);
  if (result.length > 1 && Math.hypot(result[0][0] - result.at(-1)![0], result[0][1] - result.at(-1)![1]) < 0.0001) result.pop();
  return result;
}

export function polygonFeature(points: Point[]): Feature<Polygon> {
  const ring = points.map(toLngLat);
  return { type: 'Feature', properties: { synthetic: true }, geometry: { type: 'Polygon', coordinates: [ring.length ? [...ring, ring[0]] : []] } };
}

export function validateParcel(input: Point[]): ValidationResult {
  const points = normalizePoints(input);
  const fail = (issues: string[]): ValidationResult => ({ valid: false, issues, area: null, perimeter: null, boundaryClearance: null, vertices: points.length, roadConflicts:null,zoningStatus:'UNKNOWN',containmentStatus:'UNKNOWN' });
  if (points.length < 3) return fail(['At least three distinct vertices are required.']);
  if (points.length > 500) return fail(['Use at most 500 vertices for this demonstration.']);
  if (points.some(p => p.length !== 2 || p.some(v => !Number.isFinite(v)))) return fail(['Every coordinate must be a finite easting and northing.']);
  if (points.some(p => p[0] < 100000 || p[0] > 900000 || p[1] < 0 || p[1] > 10000000)) return fail(['Coordinates must be EPSG:32647 metres, not longitude/latitude.']);
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]) < 0.01) return fail(['Vertices must be distinct and at least 1 cm apart.']);
    }
  }
  try {
    const shape = reader.read({ type: 'Polygon', coordinates: [[...points, points[0]]] });
    if (!new IsValidOp(shape).isValid()) return fail(['The polygon is self-intersecting or topologically invalid. Move the crossing vertices.']);
    const area = shape.getArea() as number;
    if (area < 1) return fail(['The polygon must enclose at least 1 m². This is an editor limit, not a legal minimum.']);
    // Engineering validity is deliberately independent of zoning. There is no
    // authoritative boundary in this variant: never fabricate containment.
    return { valid: true, issues: [], area, perimeter: shape.getLength(), boundaryClearance:null, vertices: points.length, roadConflicts:mappedRoadConflicts(points),zoningStatus:'UNKNOWN',containmentStatus:'UNKNOWN' };
  } catch {
    return fail(['Geometry could not be evaluated. Check the vertex coordinates.']);
  }
}

export function edgeLength(points: Point[], index: number): number {
  const p = points[index], q = points[(index + 1) % points.length];
  return p && q ? Math.hypot(p[0] - q[0], p[1] - q[1]) : 0;
}

export function roadPoints(points: Point[], index: number | null, width: number): Point[] {
  if (index === null || !Number.isFinite(width) || width <= 0 || index >= points.length) return [];
  const a = points[index], b = points[(index + 1) % points.length];
  const length = edgeLength(points, index);
  if (!length) return [];
  const direction = signedArea(points) >= 0 ? 1 : -1;
  const dx = (b[1] - a[1]) / length * width * direction;
  const dy = -(b[0] - a[0]) / length * width * direction;
  return [a, b, [b[0] + dx, b[1] + dy], [a[0] + dx, a[1] + dy]];
}

export function parseCoordinates(text: string): Point[] {
  const lines = text.trim().split(/\n/).filter(line => line.trim());
  if (lines.length > 501) throw new Error('Use at most 500 vertices plus an optional closing coordinate.');
  return normalizePoints(lines.map((line, index) => {
    const fields = line.trim().split(/[\s,]+/);
    if (fields.length !== 2 || fields.some(field => !Number.isFinite(Number(field)))) throw new Error(`Line ${index + 1}: enter easting, northing as two numbers.`);
    return [Number(fields[0]), Number(fields[1])];
  }));
}
