import {describe,it,expect} from 'vitest';
import {SEED,validateParcel,toLngLat,toMetres,roadPoints,signedArea,edgeLength,normalizePoints,parseCoordinates,type Point} from '../../frontend/src/domain/geometry';
describe('synthetic engineering geometry without geographic zoning evidence',()=>{
  it('measures the independent 80 × 50 m seed and returns mandatory geographic unknowns',()=>{
    const r=validateParcel(SEED);expect(r.valid).toBe(true);expect(r.area).toBe(4000);expect(r.perimeter).toBe(260);expect(r.boundaryClearance).toBeNull();expect(r.zoningStatus).toBe('UNKNOWN');expect(r.containmentStatus).toBe('UNKNOWN');
  });
  it('accepts valid shapes without pretending to identify their actual zone',()=>{
    const alternate:Point[]=[[400000,1500000],[400080,1500000],[400080,1500050],[400000,1500050]];
    for(const points of [alternate,[...SEED].reverse(),[...SEED,SEED[0]]]){const r=validateParcel(points);expect(r.valid).toBe(true);expect(r.area).toBe(4000);expect(r.zoningStatus).toBe('UNKNOWN');expect(r.containmentStatus).toBe('UNKNOWN');}
  });
  it('retains metric round-trip precision and concave area',()=>{
    expect(validateParcel(SEED.map(p=>toMetres(toLngLat(p)))).area).toBeCloseTo(4000,3);
    expect(validateParcel([[667600,1531000],[667680,1531000],[667680,1531025],[667640,1531025],[667640,1531050],[667600,1531050]]).area).toBe(3000);
  });
  it('rejects crossing, repeated, wrong-CRS, nonfinite, tiny and over-limit geometry',()=>{
    const cases:Point[][]=[[SEED[0],SEED[2],SEED[1],SEED[3]],[SEED[0],SEED[1],SEED[1],SEED[2]],[[NaN,0],...SEED],SEED.map(toLngLat),[[667600,1531000],[667600.1,1531000],[667600,1531000.1]],Array.from({length:501},(_,i)=>[667640+20*Math.cos(i),1531025+20*Math.sin(i)])];
    for(const points of cases){const r=validateParcel(points);expect(r.valid).toBe(false);expect(r.area).toBeNull();expect(r.zoningStatus).toBe('UNKNOWN');expect(r.containmentStatus).toBe('UNKNOWN');}
  });
  it('keeps fictional frontage geometry and coordinate parsing deterministic',()=>{
    const road=roadPoints(SEED,0,16);expect(Math.abs(signedArea(road))).toBe(1280);expect(edgeLength(SEED,0)).toBe(80);expect(roadPoints(SEED,null,16)).toEqual([]);expect(roadPoints(SEED,0,NaN)).toEqual([]);expect(roadPoints([...SEED].reverse(),2,16)[2][1]).toBe(1530984);
    expect(normalizePoints([...SEED,SEED[0]])).toEqual(SEED);expect(parseCoordinates(SEED.map(p=>p.join(',')).join('\n'))).toEqual(SEED);expect(()=>parseCoordinates('667600,1531000\nbad')).toThrow(/Line 2/);
  });
});
