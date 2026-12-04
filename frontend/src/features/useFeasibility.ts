import {useEffect,useRef,useState} from 'react';
import type {WorkspaceInput,WorkspaceReport} from '../domain/spatial/model';

export function useFeasibility(input:WorkspaceInput){
  const [state,setState]=useState<{input:WorkspaceInput;result:WorkspaceReport}|null>(null);
  const worker=useRef<Worker|null>(null),revision=useRef(0);
  const queued=useRef<{revision:number;input:WorkspaceInput}|null>(null);
  const running=useRef<{revision:number;input:WorkspaceInput}|null>(null);
  const latest=useRef(input);latest.current=input;
  async function fallback(request:{revision:number;input:WorkspaceInput}){
    const {evaluateWorkspace}=await import('../domain/spatial/engine');
    if(request.revision!==revision.current)return;
    const result=evaluateWorkspace(request.input);
    if(request.revision===revision.current)setState({input:request.input,result});
  }
  function dispatch(){
    if(running.current||!queued.current)return;
    const request=queued.current;queued.current=null;
    if(worker.current){running.current=request;worker.current.postMessage(request);}
    else void fallback(request);
  }
  useEffect(()=>{
    let instance:Worker|undefined,active=true;
    try{
      instance=new Worker(new URL('../workers/geometry.worker.ts',import.meta.url),{type:'module'});worker.current=instance;
      instance.onmessage=event=>{
        if(!active)return;
        const request=running.current;
        if(!request||request.revision!==event.data.revision)return;
        running.current=null;
        if(request.revision===revision.current)setState({input:request.input,result:event.data.result});
        dispatch();
      };
      instance.onerror=()=>{if(!active||worker.current!==instance)return;instance?.terminate();worker.current=null;running.current=null;queued.current={revision:revision.current,input:latest.current};dispatch();};
    }catch{worker.current=null;}
    return ()=>{active=false;instance?.terminate();worker.current=null;running.current=null;};
  },[]);
  useEffect(()=>{
    queued.current={revision:++revision.current,input};dispatch();
  },[input]);
  // One in-flight evaluation and one latest pending input; obsolete results
  // never attach to current geometry, including the dynamic fallback path.
  return state?.input===input?state.result:null;
}
