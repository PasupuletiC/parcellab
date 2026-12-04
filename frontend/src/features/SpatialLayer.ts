import * as THREE from 'three';
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as LibreMap } from 'maplibre-gl';
import { toLngLat, type Point } from '../domain/geometry';
import type { SpatialReport } from '../domain/spatial/engine';
import type { Surface } from '../domain/spatial/topology';
import { contextBuildings } from '../domain/spatial/context';
import type {SpatialView} from '../domain/spatial/model';
export type {SpatialView} from '../domain/spatial/model';

/** One map camera and WebGL context. No parallel visual footprint generator. */
export class SpatialLayer implements CustomLayerInterface {
  id='canonical-three';type='custom' as const;renderingMode='3d' as const;
  private renderer?:THREE.WebGLRenderer;
  private scene=new THREE.Scene();private camera=new THREE.Camera();
  private surroundings=new THREE.Group();private scenario=new THREE.Group();private contextKey='';
  private model=new THREE.Matrix4();private map?:LibreMap;
  private view:SpatialView='plan';
  private quantities:{gfa:number;height:number|null;storeys:number;siteArea:number}|null=null;
  private origin=MercatorCoordinate.fromLngLat(toLngLat([667640,1531025]));
  private scale=this.origin.meterInMercatorCoordinateUnits();
  constructor(private failed:()=>void){
    this.scene.add(this.surroundings,this.scenario,new THREE.AmbientLight(0xffffff,2));
    const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(-100,-150,250);this.scene.add(light);
  }
  onAdd(map:LibreMap,gl:WebGL2RenderingContext){
    this.map=map;
    try {this.renderer=new THREE.WebGLRenderer({canvas:map.getCanvas(),context:gl,antialias:true});this.renderer.autoClear=false;}
    catch{this.failed();}
  }
  private clear(group:THREE.Group){
    group.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.LineSegments){o.geometry.dispose();const m=o.material;for(const material of Array.isArray(m)?m:[m])material.dispose();}});
    group.clear();
  }
  update(report:SpatialReport|null,view:SpatialView,context:boolean,points:Point[],conservative=false){
    this.view=view;
    const measured=report?.alternatives.find(d=>d.id===view);
    this.quantities=measured&&report?{gfa:measured.gfa,height:measured.height,storeys:measured.storeys,siteArea:report.siteArea}:null;
    this.clear(this.scenario);
    if(view==='plan'||!report){this.map?.triggerRepaint();return;}
    const p=points[0]??[667640,1531025];
    this.origin=MercatorCoordinate.fromLngLat(toLngLat(p));this.scale=this.origin.meterInMercatorCoordinateUnits();
    this.model.makeTranslation(this.origin.x,this.origin.y,0).scale(new THREE.Vector3(this.scale,-this.scale,this.scale));
    const key=JSON.stringify([p,context]);
    if(key!==this.contextKey){
      this.clear(this.surroundings);this.contextKey=key;
      if(context)for(const building of contextBuildings){
        const q=building.geometry.coordinates[0]?.[0]?.[0];
        if(q&&Math.hypot(q[0]-p[0],q[1]-p[1])<230)this.add(building.geometry,0,building.height,building.recorded?0x9aaba5:0xb4b8af,0.48,this.surroundings);
      }
    }
    this.add(report.exclusions,0.05,0.12,0xb44b40,0.65);
    if(view==='envelope'){
      if(conservative)this.add(report.envelope,0,report.cap,0x5c9990,0.28);
      else for(const band of report.bands)this.add(band.geometry,band.base,band.top,0x5c9990,0.28);
    }
    else {
      const design=report.alternatives.find(d=>d.id===view);
      if(design){
        this.add(design.planting,0.12,0.22,0x718b49,0.9);
        for(const floor of design.floors)this.add(floor.geometry,floor.base,floor.top,view==='A'?0x447f9b:0x916c4e,0.94);
      }
    }
    this.map?.triggerRepaint();
  }
  private xy(p:Point){const m=MercatorCoordinate.fromLngLat(toLngLat(p));return new THREE.Vector2((m.x-this.origin.x)/this.scale,-(m.y-this.origin.y)/this.scale);}
  private add(surface:Surface,base:number,top:number,color:number,opacity:number,target:THREE.Group=this.scenario){
    for(const rings of surface.coordinates){
      const outer=rings[0].slice(0,-1).map(p=>this.xy(p));
      const s=new THREE.Shape(outer);
      for(const hole of rings.slice(1))s.holes.push(new THREE.Path(hole.slice(0,-1).map(p=>this.xy(p))));
      const geo=new THREE.ExtrudeGeometry(s,{depth:top-base,bevelEnabled:false,steps:1});geo.translate(0,0,base);
      const mesh=new THREE.Mesh(geo,new THREE.MeshLambertMaterial({color,transparent:opacity<1,opacity,side:THREE.DoubleSide,depthWrite:opacity>0.5}));
      target.add(mesh);
      const edges=new THREE.LineSegments(new THREE.EdgesGeometry(geo),new THREE.LineBasicMaterial({color:color===0xb44b40?0x8a2924:0x244e49,transparent:true,opacity:0.8}));target.add(edges);
    }
  }
  render(_gl:WebGL2RenderingContext,args:CustomRenderMethodInput){
    if(!this.renderer)return;
    this.camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(this.model);
    this.renderer.resetState();this.renderer.render(this.scene,this.camera);this.renderer.resetState();
    const canvas=this.map?.getCanvas();
    if(canvas){canvas.dataset.threeView=this.view;canvas.dataset.threeFrames=String(Number(canvas.dataset.threeFrames??0)+1);canvas.dataset.threeGeometries=String(this.renderer.info.memory.geometries);canvas.dataset.threeTextures=String(this.renderer.info.memory.textures);canvas.dataset.threeCalls=String(this.renderer.info.render.calls);canvas.dataset.threeGfa=String(this.quantities?.gfa??'');canvas.dataset.threeHeight=String(this.quantities?.height??'');canvas.dataset.threeStoreys=String(this.quantities?.storeys??'');canvas.dataset.threeSiteArea=String(this.quantities?.siteArea??'');}
  }
  onRemove(){this.clear(this.scenario);this.clear(this.surroundings);this.scene.clear();this.contextKey='';this.renderer?.dispose();this.renderer=undefined;const c=this.map?.getCanvas();if(c){c.dataset.threeGeometries='0';c.dataset.threeTextures='0';c.dataset.threeCalls='0';}this.map=undefined;}
}
