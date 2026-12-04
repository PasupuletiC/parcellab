import type { Point, ValidationResult } from '../geometry';
import type { LegalSource } from './sources';

export type Status = 'PASS' | 'FAIL' | 'UNKNOWN' | 'NOT APPLICABLE';
export type NullableNumber = number | null;
export type BuildingUse = 'collective-residential' | 'detached-house' | 'small-office' | 'unsupported';
export type Proposal = {
  use: BuildingUse;
  operatingArea?: NullableNumber;
  externalOperatingArea?: NullableNumber;
  floorHeight?: NullableNumber;
  buildingCount: number;
  gfa: NullableNumber;
  largestFloorArea: NullableNumber;
  openSpace: NullableNumber;
  plantingArea: NullableNumber;
  height: NullableNumber;
  storeys: NullableNumber;
  roof: 'flat' | 'pitched' | 'unknown';
  frontClearance: NullableNumber;
  sideClearance: NullableNumber;
  rearClearance: NullableNumber;
  sideOpenings: 'all-storeys' | 'none' | 'unknown';
  rearOpenings: 'all-storeys' | 'none' | 'unknown';
  solidWallParapet: boolean | null;
  continuousRoadWidth: NullableNumber;
  connectingRoadWidth: NullableNumber;
  secondConnectingRoadWidth: NullableNumber;
  distanceToQualifyingRoad: NullableNumber;
  platformBoundaryDistance: NullableNumber;
  publicLowIncomeProject: boolean | null;
  fireAccessWidth: NullableNumber;
  fireRouteClear: boolean | null;
};
export type ScenarioInput = { points: Point[]; frontage: number | null; roadWidth: NullableNumber; proposal: Proposal };
export type RuleResult = {
  id: string; title: string; status: Status; applicability: string;
  calculation: string; actual: number | null; required: number | null; unit: string;
  explanation: string; assumptions: string[]; sources: LegalSource[];
  confidence: 'VERIFIED TEXT / SCENARIO INPUTS' | 'QUALIFIED' | 'INSUFFICIENT EVIDENCE';
};
export type FeasibilityReport = {
  version: string; geometry: ValidationResult; overall: Status; rules: RuleResult[];
  counts: Record<Status,number>;
  metrics: { maxGfa: number | null; osrOpen: number | null; residentialOpen: number | null; combinedOpen: number | null; plantingRequired: number | null };
  classification: { large: boolean | null; extraLarge: boolean | null; highRise: boolean | null };
};

export const DEFAULT_PROPOSAL: Proposal = {
  use:'collective-residential', buildingCount:1, gfa:3000, largestFloorArea:1000,
  openSpace:1200, plantingArea:600, height:12, storeys:4, roof:'flat',
  frontClearance:3,sideClearance:3,rearClearance:3,
  sideOpenings:'all-storeys',rearOpenings:'all-storeys',solidWallParapet:null,
  continuousRoadWidth:16, connectingRoadWidth:16, secondConnectingRoadWidth:null,
  distanceToQualifyingRoad:null,platformBoundaryDistance:null,publicLowIncomeProject:false,
  fireAccessWidth:null,fireRouteClear:null,
};
