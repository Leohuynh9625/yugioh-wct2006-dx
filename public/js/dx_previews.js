import { gates, summonGate } from "./ui/summon_gates.js";
import { cardMotion } from "./ui/card_motion.js";
import { activationShaders, strand, scatter } from "./ui/activation_shaders.js";
import * as T from './vendor/three.module.min.js';

export const previews = [
  ['Spell','Spell activation',55144522,'#32f4ac',1.8],
  ['Trap','Trap activation',44095762,'#df65ff',1.6],
  ['Monster','Monster effect',71413901,'#ffcc51',1.75],
  ['Target','Target lock',14087893,'#4edbff',2.1],
  ['Negate','Negate',55144522,'#ff485e',1.85],
  ['Equip','Equip',40619825,'#62ffda',2.45],
  ['Draw','Draw',89631139,'#5ceaff',1.18],
  ['Set','Set',89631139,'#648aff',1.22],
  ['Flip','Flip',89631139,'#ffef98',1.42],
  ['Tribute','Tribute',89631139,'#ffb442',1.38],
  ['Banish','Banish',89631139,'#b25bff',1.6],
  ...Object.entries(gates).map(([kind,[name,id,color]])=>[name,name+" Summon",id,"#"+color.toString(16).padStart(6,"0"),1.85,kind])
];
const ease = x => {x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)};
const pi=Math.PI;
export function createPreviews({scene,plane,card,loader,hero,seal,wave,flare,pillar,trail,particles,sparks,camera,clock,center,pulse,uniforms}){
  const cards=new Map();
  for(const [,,id] of previews.filter(p=>!p[5]))if(!cards.has(id))cards.set(id,card(id).obj);
  const back=loader.load('/assets/card_back.png');
  back.colorSpace=T.SRGBColorSpace;
  const reverse=new T.Mesh(new T.PlaneGeometry(1.6,2.33),new T.MeshBasicMaterial({map:back}));
  reverse.rotation.x=pi/2;
  reverse.position.y=-.035;
  cards.get(44095762).add(reverse);
  const intensity=uniforms.intensity={value:0};
  const shine=uniforms.shine={value:0};
  const edge=plane(2.5,3.24,activationShaders.edge);
  edge.position.y=.05;
  const mark=plane(4.6,4.6,activationShaders.mark);
  const stop=plane(3.5,3.5,activationShaders.stop);
  // A thin travelling pulse for targeting, two interwoven strands for equipment.
  const links=[0,1].map(i=>{
    const curve=new T.QuadraticBezierCurve3(new T.Vector3(-2,.27,1.55),
      new T.Vector3(0,2.15,0),new T.Vector3(2,.28,-1.55));
    const m=strand(curve,i,uniforms);scene.add(m);return m;
  });
  const bead=new T.Mesh(new T.OctahedronGeometry(.12),new T.MeshBasicMaterial({color:0xffffff}));
  scene.add(bead);
  stop.material.depthTest=false;
  const fragment=new T.Object3D();
  const path=links[0].geometry.parameters.path;
  const moving=cards.get(89631139);
  moving.add(reverse.clone());
  moving.scale.set(.87,1,.83);
  const portals=new Map();
  const motions=previews.slice(6).filter(p=>!p[5]).map(([kind])=>{
    const start=kind==="Draw" ? new T.Vector3(2.4,.24,-1.5) : new T.Vector3(0,.1,0);
    moving.position.copy(start);
    const end=kind==="Draw" ? new T.Vector3(-1.6,.8,2.25) : start;
    return cardMotion(scene,kind,moving,end,kind==="Set"?pi/2:0,0);
  });
  function reset(){
    for(const fx of portals.values()) for(const obj of fx.objects) obj.visible=false;
    for(const fx of motions) for(const obj of fx.objects) obj.visible=false;
    for(const obj of cards.values())obj.visible=false;
    for(const obj of [mark,stop,edge,bead,...links])obj.visible=false;
    sparks.position.set(0,0,0);sparks.quaternion.identity();
  }
  function draw(i,t){
    reset();
    const [,,id,,duration,kind]=previews[i];
    if(kind){
      if(!cards.has(id))cards.set(id,card(id).obj);
      if(!portals.has(kind))portals.set(kind,summonGate(scene,kind,new T.Vector3(0,.06,0)));
      for(const obj of [hero.obj,seal,wave,flare,pillar,trail]) obj.visible=false;
      sparks.count=0;
      const u=Math.min(1,t/1.66), f=ease((u-.16)/.46);
      clock.value=t;center.value=0;pulse.value=.45*Math.exp(-Math.abs(u-.62)*15);
      camera.position.set(0,5.6,6.4);
      camera.lookAt(0,kind==="PENDULUM" ? .86 : .48,0);
      const src=cards.get(id);
      src.visible=u>=.16;
      src.position.set(0,.09+2.45*(1-f),0);
      src.rotation.set(0,.52*(1-f),0);
      src.scale.set(.87,1,.83).multiplyScalar(.46+.54*f);
      portals.get(kind).update(u);
      return;
    }
    const src=cards.get(id);
    moving.scale.set(.87,1,.83);
    if(i>=6){
      const fx=motions[i-6];
      for(const obj of [hero.obj,seal,wave,flare,pillar,trail]) obj.visible=false;
      sparks.count=0;
      const u=Math.max(0,Math.min(1,(t-.12)/(duration-.36)));
      clock.value=t;center.value=0;pulse.value=.1*Math.sin(pi*u);
      camera.position.set(0,5.1,5.5);
      camera.lookAt(0,previews[i][0]==="Tribute" ? .96 : .36,0);
      for(const obj of fx.objects) obj.visible=true;
      fx.update(u);
      return;
    }
    const trap=i===1, monster=i===2, target=i===3, negate=i===4, equip=i===5;
    const linked=target||equip;
    const hit=[.48,.35,.53,.86,.94,.98][i];
    const age=t-hit,fade=1-ease((t-duration+.45)/.42);
    const lift=ease(t/hit)*fade;
    const impact=age<0?0:Math.exp(-age*6);
    clock.value=t;center.value=linked?-1.55:0;
    uniforms.focusTime.value=hit;
    pulse.value=impact+.13*lift;
    camera.position.set(0,7.5,7.8);camera.lookAt(0,.33,0);
    const x=linked?-2:0,z=linked?1.55:0;
    src.visible=true;
    src.position.set(x,.14+lift*(linked ? .15:monster ? .28:.78),z);
    src.rotation.set(linked?0:(monster ? .21 : .42)*lift,0,0);
    if(trap){
      const flip=ease((t-.07)/.28);
      src.rotation.z=pi*(1-flip);
      src.position.y+=.86*Math.sin(pi*flip);
    }
    src.children[0].material.color.setScalar(negate?1-.82*ease((t-.36)/.2):1);
    hero.obj.visible=linked;
    hero.obj.position.set(2,.14,-1.55);
    hero.obj.rotation.set(0,0,0);
    const host=equip&&age>=0?hero.obj:src;
    if(edge.parent!==host)host.add(edge);
    edge.visible=!negate||t<.42;
    intensity.value=ease(t/.25)*(equip?1:fade);
    shine.value=monster?1.4*impact:0;
    seal.visible=!monster&&!linked&&!negate&&fade>0;
    seal.position.set(0,.02,0);
    seal.scale.setScalar(.83*lift);
    pillar.visible=trap&&age>=0&&age<.46;
    pillar.position.set(0,3,-1.12);
    trail.visible=false;
    const px=linked?2:0,pz=linked?-1.55:0;
    wave.visible=age>=0&&age<.27;
    wave.position.set(px,.035,pz);
    wave.scale.setScalar(.37+.91*(1-(1-Math.min(1,Math.max(0,age/.27)))**2));
    flare.material.depthTest=false;
    flare.visible=age>=0&&age<.68;
    flare.position.set(px,linked ? .34:src.position.y+.18,pz-(linked?0:.12));
    flare.quaternion.copy(camera.quaternion);
    flare.scale.setScalar(target ? .36 : monster ? .65 : .75);
    sparks.position.set(px,linked?0:src.position.y,pz);
    particles(negate ? -1 : age,0,trap?1.35:negate ? .82:.72);
    if(linked){
      const progress=ease((t-.22)/(hit-.22));
      links.forEach((line,j)=>{
        line.visible=(!j||equip)&&progress>0;
        line.material.uniforms.limit.value=progress;
        line.material.uniforms.equip.value=Number(equip);
      });
      bead.visible=progress>0&&progress<1;
      path.getPointAt(progress,bead.position);
      mark.visible=t>.38&&target;
      mark.position.set(2,.25,-1.55);
      mark.scale.setScalar(1.55-.55*ease((t-.38)/.48));
      if(equip&&age>=0){
        hero.obj.position.y+=.22*Math.sin(pi*ease(age/.55));
      }
    }
    if(negate){
      // Break the ring and slash into fragments along their actual contours.
      if(age>=0 && age<.69){
        const u=Math.min(1,age/.69);
        sparks.position.set(0,src.position.y+.36,.16);
        sparks.quaternion.copy(camera.quaternion);
        sparks.count=Math.min(160,Math.floor(sparks.instanceMatrix.count*.35));
        scatter(sparks,fragment,u);
      }
      stop.visible=t>=.32&&age<.07;
      stop.position.set(0,src.position.y+.36,.16);
      stop.quaternion.copy(camera.quaternion);
      stop.scale.setScalar((1.45-.45*ease((t-.32)/.17))*(1-ease(age/.07)));
    }
  }
  return {draw,reset,particleCount:i=>portals.get(previews[i]?.[5])?.objects.at(-1).count ?? motions[i-6]?.count ?? sparks.count};
}
