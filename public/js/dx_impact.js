import { damageShake, shieldMarkup } from "./ui/combat_feedback.js";
import * as T from "./vendor/three.module.min.js";

const red = "#ff405e";
export const impacts = [
  ["Damage",red,1.85],
  ["Direct Attack","#ff9f54",1.85],
  ["LP Loss",red,2.05],
  ["LP Recovery","#32f4ac",2.05],
  ["Battle Protection","#58deff",2],
  ["Final Blow","#ff5335",2.6]
];
export const transfers = [
  ["Discard","Hand","Graveyard","#f5bd5d"],
  ["Mill","Deck","Graveyard","#6bcaff"],
  ["Return to Hand","Field","Hand","#46f6d3"],
  ["Deck Banish","Deck","Banished","#c898ff"]
];
const clamp = x=>Math.max(0,Math.min(1,x));
const ease = x=>{x=clamp(x);return x*x*(3-2*x)};
const pi=Math.PI;

export function createImpactStage({scene,camera,hero,enemy,loader,particles,flare,wave,trail,clock,pulse,center,uniforms,hud}) {
  const shield=hud.querySelector(".test-shield");
  shield.innerHTML=shieldMarkup();
  const life=hud.querySelector(".test-life"),fill=life.querySelector("i"),digits=life.querySelector("b"),delta=life.querySelector("span");
  const route=hud.querySelector(".test-route");
  const back=loader.load("/assets/card_back.png");
  back.colorSpace=T.SRGBColorSpace;
  const moving=hero.obj.clone();
  const reverse=new T.Mesh(new T.PlaneGeometry(1.6,2.33),new T.MeshBasicMaterial({map:back}));
  reverse.rotation.x=pi/2;
  reverse.position.y=-.036;
  moving.add(reverse);
  const deck=moving.clone();
  deck.rotation.z=pi;
  deck.position.set(-2,.21,-.65);
  for(let i=1;i<5;i++){
    const layer=reverse.clone();
    layer.position.y+=.064*i;
    deck.add(layer);
  }
  scene.add(moving,deck);
  const start=new T.Vector3(),end=new T.Vector3();
  function reset(){
    moving.visible=deck.visible=false;
    hud.hidden=life.hidden=shield.hidden=route.hidden=true;
  }
  reset();
  function transfer(index,t) {
    const [,source,dest]=transfers[index];
    hud.hidden=route.hidden=false;
    route.textContent=source+"  →  "+dest;
    camera.position.set(0,5.9,6.8);
    camera.lookAt(0,.38,0);
    const fromDeck=source==="Deck",hand=dest==="Hand";
    deck.visible=fromDeck;
    moving.visible=true;
    start.set(-2,fromDeck?.29:.1,source==="Hand"?1:-.65);
    end.set(2,.1,hand?1:0);
    const u=clamp((t-.15)/1.05);
    const k=ease(u),lift=4*u*(1-u);
    moving.position.lerpVectors(start,end,k);
    moving.position.y+=1.65*lift;
    moving.position.x-=lift*(source==="Hand"?.35:.9);
    moving.rotation.set(.33*lift,(dest==="Banished"?pi*.5*k:0)+.18*lift,(fromDeck?pi*(1-k):0)-.12*lift);
    moving.scale.setScalar(1+.12*lift);
    clock.value=t;center.value=0;pulse.value=.16*lift;
  }
  function impact(index,t,power){
    const direct=index===1,heal=index===3,meter=index===2||heal,guard=index===4,final=index===5;
    const hit=meter?.35:final?1.12:.62;
    const elapsed=t-hit;
    // Stretch the approach and the first few frames of contact for a finishing hit.
    const age=final ? (elapsed < -.65 ? elapsed+.5005 : elapsed < .3 ? elapsed*.23 : elapsed-.231) : elapsed;
    const strength=final?1.7:guard?.65:.46+power/4400;
    const flash=age<0?0:Math.exp(-age*5)*strength;
    const shake=heal||guard?0:flash*damageShake(power)*(final?.6:.34);
    const z=direct?2.35:meter?0:-1.17;
    clock.value=age;uniforms.focusTime.value=0;
    center.value=z;pulse.value=flash;
    camera.position.set(0,7.1,8.35-(final?ease(t/.96)*1.4*(1-ease(elapsed/.92)):0));
    camera.lookAt(0,.32,0);
    camera.position.x+=shake*Math.sin(t*103);
    camera.position.y+=shake*Math.cos(t*79);
    camera.updateMatrixWorld();
    hud.hidden=false;
    if(!meter){
      const dash=clamp(1+age/.29)**2,wind=ease((age+.61)/.27);
      const recoil=1-(1-clamp((age-.06)/.45))**3;
      const path=dash*(1-recoil);
      const jump=wind*(1-dash)+Math.sin(pi*recoil);
      const sign=direct?-1:1;
      const pos=sign*(2.5+.56*wind*(1-dash)-(direct?4.85:2.5)*path);
      hero.obj.visible=true;
      hero.obj.position.set(0,.14+.54*jump+(direct?2*path:0),pos);
      hero.obj.rotation.set(.25*jump+(direct ? .62*path : 0),direct ? pi : 0,.16*jump);
      enemy.obj.visible=!direct;
      const knock=guard?0:strength*ease(age/.12)*(1-ease((age-.15)/.36));
      enemy.obj.position.set(0,.14+.34*knock,-2.34-.62*knock);
      enemy.obj.rotation.set(-.21*knock,pi,0);
      const length=(direct?4.5:2.5)*dash*(1-ease(age/.13));
      trail.visible=length>.01;
      trail.position.set(0,hero.obj.position.y-.055,pos+sign*(1.16+length/2));
      trail.scale.set(1,length,1);
      if(guard){
        const p=enemy.obj.position.clone().project(camera);
        shield.hidden=false;
        shield.style.left=(p.x+1)*50+"%";
        shield.style.top=(1-p.y)*50+"%";
        shield.style.opacity=ease((age+.24)/.18)*(1-ease((age-.46)/.38));
        shield.style.transform="translate(-50%,-50%) scale("+(.66+.34*ease((age+.24)/.18)+.26*flash)+")";
      }
    }
    if(meter||final){
      life.hidden=false;
      life.classList.toggle("centered",meter);
      const u=clamp(age/.96),base=final?power:heal?2800:8000;
      const value=base+Math.round((heal?1:-1)*power*(1-(1-u)**3));
      digits.textContent=value;
      fill.style.width=value/80+"%";
      fill.style.filter="brightness("+(1+flash)+")";
      delta.textContent=(heal?"+":"−")+power;
      delta.style.opacity=ease(age/.1)*(1-ease((age-.92)/.4));
      delta.style.transform="translateY("+(-24*u)+"px)";
    }
    wave.visible=age>=0&&age<.27;
    wave.position.set(0,.06,z);
    wave.scale.setScalar(.27+(final?1.55:1)*ease(age/.26));
    flare.visible=age>=0&&age<.75;
    flare.position.set(0,direct?2.1:.56,z);
    flare.quaternion.copy(camera.quaternion);
    flare.scale.setScalar(final?1.7:1);
    particles(age,z,strength);
  }
  return {reset,impact,transfer};
}
