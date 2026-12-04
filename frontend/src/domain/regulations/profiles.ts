import type {BuildingUse} from './types';

/** Narrow scenario scopes, not a complete legal building taxonomy. */
export const USE_PROFILES = {
  'collective-residential': {label:'Collective residential',openFraction:0.30,targetGfa:3000,aStoreys:3,bStoreys:5,floorHeight:3.2},
  'detached-house': {label:'Detached house · ≤300 m² GFA',openFraction:0.30,targetGfa:300,aStoreys:1,bStoreys:2,floorHeight:3.2},
  'small-office': {label:'Small office · ≤300 m² operating area',openFraction:0.10,targetGfa:300,aStoreys:2,bStoreys:3,floorHeight:3.2},
} as const;
export type SupportedUse=keyof typeof USE_PROFILES;
export const supportedUse=(use:BuildingUse):use is SupportedUse=>use in USE_PROFILES;
export const isSmallHouse=(use:BuildingUse,gfa:number)=>use==='detached-house'&&gfa<=300;
