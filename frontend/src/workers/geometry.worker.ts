import { evaluateWorkspace, type WorkspaceInput } from '../domain/spatial/engine';
self.onmessage = (event: MessageEvent<{ revision: number; input: WorkspaceInput }>) => {
  self.postMessage({ revision: event.data.revision, result: evaluateWorkspace(event.data.input) });
};
