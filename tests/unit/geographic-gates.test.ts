import {it,expect} from 'vitest';
import {SEED} from '../../frontend/src/domain/geometry';
import {DEFAULT_PROPOSAL} from '../../frontend/src/domain/regulations/types';
import {evaluateWorkspace,DEFAULT_DESIGN} from '../../frontend/src/domain/spatial/engine';
it('both geographic gates persist through all types, edits and measured reports',()=>{
  for(const use of ['collective-residential','detached-house','small-office'] as const){
    const i={points:SEED,frontage:0,roadWidth:16,proposal:{...DEFAULT_PROPOSAL,use,externalOperatingArea:0},design:{...DEFAULT_DESIGN,targetGfa:use==='collective-residential'?3000:300}};
    const r=evaluateWorkspace(i);
    for(const report of [r,...r.spatial.alternatives.map(d=>d.report)])for(const id of ['zoning-evidence','containment-evidence']){expect(report.rules.find(q=>q.id===id)?.status).toBe('UNKNOWN');expect(report.overall).not.toBe('PASS');}
  }
});
