import { impacts, transfers, createImpactStage } from "./dx_impact.js";
import { chainStage } from "./ui/chain_stage.js";
import { attributeEffect } from "./ui/attribute_effects.js";
import {previews,createPreviews} from "./dx_previews.js";
import { fragments } from "./ui/dx_shaders.js";
import * as T from "./vendor/three.module.min.js";

const $ = id => document.getElementById(id);
const canvas = $("stage");
const renderer = new T.WebGLRenderer({canvas,antialias:true});
const scene = new T.Scene();
scene.background = new T.Color(0x050a16);
const camera = new T.PerspectiveCamera(44,1,.1,60);
const tau = Math.PI*2, clamp = x => Math.max(0,Math.min(1,x));
const smooth = x => {x=clamp(x);return x*x*(3-2*x)};
const palette={Dark:"#b893ff",Light:"#fff2ad",Fire:"#ff7045",Water:"#45caff",Wind:"#55f5bb",Earth:"#f2ae68",Divine:"#ffd245"};
const tint=new T.Color(), clock={value:0}, pulse={value:0}, center={value:0};
let action=0, quality=1, slow=false, t=0, power=3000, last=performance.now();
const duration=[1.85,1.85,2.1,...previews.map(p=>p[4]),3.4];
const chainIndex=duration.length-1;
const transferIndex=duration.length;
const impactIndex=transferIndex+transfers.length;
duration.push(...transfers.map(()=>1.75),...impacts.map(p=>p[2]));
const uniforms={ink:{value:tint},time:clock,flash:pulse,focus:center};
const vertex=`varying vec2 v;
void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
function plane(w,h,fragment,add=true){
  const obj=new T.Mesh(new T.PlaneGeometry(w,h),new T.ShaderMaterial({
    uniforms,vertexShader:vertex,fragmentShader:`
    varying vec2 v;uniform vec3 ink;uniform float time,flash,focus,focusTime;
    ${fragment}`,transparent:add,depthWrite:!add,side:T.DoubleSide,
    blending:add?T.AdditiveBlending:T.NormalBlending
  }));
  obj.rotation.x=-Math.PI/2;scene.add(obj);return obj;
}
plane(40,40,`void main(){
  vec2 p=(v-.5)*40.;float d=length(p);
  vec2 cell=abs(fract(p/vec2(2.,2.8)+.5)-.5);
  float grid=smoothstep(.491,.5,max(cell.x,cell.y));
  float line=1.-smoothstep(.008,.025,abs(d-4.65));
  float rim=1.-smoothstep(.004,.015,abs(d-4.77));
  float glow=exp(-length(p+vec2(0.,focus))*.85);
  vec3 col=vec3(.021,.045,.089)+vec3(.055,.125,.19)*(grid*.63+line+rim*.4+.65*exp(-d*.24));
  col+=ink*(glow*(.22+flash*.31)+.065*exp(-abs(d-4.65)*4.));
  gl_FragColor=vec4(mix(vec3(.02,.035,.075),col,1.-smoothstep(4.,10.,d)),1.);
}`,false);
const seal=plane(7,7,fragments.seal);
uniforms.focusTime={value:0};
const wave=plane(9,9,fragments.wave);
const pillar=plane(6,6,fragments.pillar);
pillar.rotation.x=0;
const flare=plane(6,6,fragments.flare);
const trail=plane(2,1,fragments.trail);
const loader=new T.TextureLoader();
function card(id){
  const obj=new T.Group();
  const tex=loader.load('/api/art/full/'+id,undefined,undefined,()=>$('status').textContent='ART UNAVAILABLE');
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  const face=new T.Mesh(new T.PlaneGeometry(1.6,2.33),new T.MeshBasicMaterial({map:tex}));
  face.rotation.x=-Math.PI/2;face.position.y=.035;
  obj.add(face,new T.Mesh(new T.BoxGeometry(1.61,.06,2.34),new T.MeshBasicMaterial({color:0xb4834a})));
  scene.add(obj);return {obj,tex};
}
const hero=card(89631139), enemy=card(70781052);
const bits=[];
let seed=77;
function rand(){seed=(seed*16807)%2147483647;return seed/2147483647}
// Each triangular fragment retains its original card UVs and pivots around its own centroid.
const pieceMat=new T.MeshBasicMaterial({map:hero.tex,side:T.DoubleSide,transparent:true});
function shard(points){
  const g=new T.BufferGeometry();
  const x=points.reduce((n,p)=>n+p[0],0)/3,y=points.reduce((n,p)=>n+p[1],0)/3;
  g.setAttribute('position',new T.Float32BufferAttribute(points.flatMap(([u,v])=>[(u-x)*1.6,0,(y-v)*2.33]),3));
  g.setAttribute('uv',new T.Float32BufferAttribute(points.flat(),2));
  const obj=new T.Mesh(g,pieceMat);scene.add(obj);
  bits.push({obj,x:(x-.5)*1.6,z:(.5-y)*2.33,s:rand()*4+1,h:rand()*4+2});
}
const grid=Array.from({length:9},(_,j)=>Array.from({length:7},(_,i)=>[
  (i+(i&&i<6?rand()*.6-.3:0))/6,(j+(j&&j<8?rand()*.6-.3:0))/8]));
for(let j=0;j<8;j++)for(let i=0;i<6;i++){
  const [a,b]=grid[j].slice(i),[c,d]=grid[j+1].slice(i);
  shard([a,b,c]);shard([c,b,d]);
}
const sparks=new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial({blending:T.AdditiveBlending,transparent:true,depthWrite:false}),420);
sparks.frustumCulled=false;scene.add(sparks);
const dummy=new T.Object3D();
const samples=Array.from({length:420},()=>[rand()*tau,rand(),rand(),rand()]);
function particles(age,z,strength){
  let n=0;
  for(let i=0;i<[96,220,420][quality];i++){
    const [a,b,c,d]=samples[i], u=(age-b*.16)/(.6+d*.64);
    if(u<0||u>1)continue;
    const r=(.15+u*(5-2*u)*strength)*(.4+c);
    const angle=a;
    const y=.06+Math.max(0,u*(6*d+2)-5*u*u);
    dummy.position.set(Math.cos(angle)*r,y,z+Math.sin(angle)*r);
    const size=(.012+.024*d)*(1-u);
    dummy.scale.set(size,size*2,size);
    dummy.rotation.z=a;
    dummy.updateMatrix();sparks.setMatrixAt(n++,dummy.matrix);
  }
  sparks.count=n;sparks.instanceMatrix.needsUpdate=true;
}
const sequences=createPreviews({scene,plane,card,loader,hero,seal,wave,flare,pillar,trail,particles,sparks,camera,clock,center,pulse,uniforms});
const demos=createImpactStage({scene,camera,hero,enemy,loader,particles,flare,wave,trail,clock,pulse,center,uniforms,hud:$("impact-hud")});
const auras=new Map();
let selectedAura,chain;
const chainExample=[
  {chainSize:1,owner:0,card:{id:55144522,name:"Pot of Greed"}},
  {chainSize:2,owner:1,card:{id:77414722,name:"Magic Jammer"},negated:true},
  {chainSize:3,owner:0,card:{id:3819470,name:"Seven Tools of the Bandit"}}
];
function draw(){
  for(const aura of auras.values()) for(const obj of aura.objects) obj.visible=false;
  demos.reset();
  if(action>=transferIndex){
    sequences.reset();
    for(const obj of [enemy.obj,hero.obj,seal,wave,flare,pillar,trail])obj.visible=false;
    for(const b of bits)b.obj.visible=false;
    sparks.count=0;
    flare.material.depthTest=true;
    if(action>=impactIndex)demos.impact(action-impactIndex,t,power);
    else demos.transfer(action-transferIndex,t);
  }else if(action===chainIndex){
    sequences.reset();
    for(const obj of [enemy.obj,hero.obj,seal,wave,flare,pillar,trail])obj.visible=false;
    for(const b of bits)b.obj.visible=false;
    sparks.count=0;
    clock.value=t;center.value=0;pulse.value=0;
    camera.position.set(0,7,7);camera.lookAt(0,0,0);
    chain??=chainStage(chainExample,card=>{
      const tex=loader.load("/api/art/full/"+card.id);
      tex.colorSpace=T.SRGBColorSpace;
      return tex;
    });
    chain.update(t/duration[action]);
  }else if(action>=3){
    enemy.obj.visible=false;
    for(const b of bits)b.obj.visible=false;
    sequences.draw(action-3,t);
  }else{
    sequences.reset();flare.material.depthTest=true;
    seal.visible=true;flare.visible=true;flare.scale.setScalar(1);
    drawCombat();
  }
  renderStage();
}
function drawCombat(){
  const summon=action===0, attack=action===1;
  const launch=.37, flight=.16;
  const summonTime=clamp(t/1.6);
  const age=t-[.768,launch+flight,.58][action], strength=.7+power/6000;
  const z=attack?-1.33:0;
  const impact=age<0?0:Math.exp(-age*5)*(attack?strength:1);
  uniforms.focusTime.value=t-age;
  clock.value=t;center.value=z;
  pulse.value=impact+(summon ? .55*Math.sin(Math.PI*clamp(t/1.55)):0);
  const shake=impact*.095;
  camera.position.set(shake*Math.sin(103*t),8+shake*Math.cos(90*t),8.4-impact*.35);
  camera.lookAt(0,.3,0);
  hero.obj.visible=action!==2||age<0;
  enemy.obj.visible=attack;
  hero.obj.position.set(0,.13+(summon?3.3*(1-smooth(summonTime/.48)):0),0);
  hero.obj.rotation.set(0,summon?-.55*(1-smooth(summonTime/.48)):0,0);
  enemy.obj.position.set(0,.13,-2.5);
  enemy.obj.rotation.set(0,Math.PI,0);
  trail.visible=false;
  if(attack){
    // At contact the two 2.34-unit cards meet edge to edge. Hold briefly before recoil.
    const wind=smooth((t-.05)/.32);
    const dash=clamp((t-launch)/flight);
    const drive=dash*(.15+.85*dash);
    const back=clamp((age-.055)/.48);
    const recoil=1-(1-back)**3;
    const settle=Math.sin(Math.PI*clamp((age-.3)/.4))**2;
    const pull=.65*strength*wind*(1-drive);
    const lift=wind*(1-drive)+Math.sin(Math.PI*back);
    const pos=2.5+pull-2.66*drive*(1-recoil)+.18*settle;
    hero.obj.position.set(0,.13+.63*lift,pos);
    hero.obj.rotation.set(.28*lift,-.14*lift,.12*lift);
    const knock=strength*(1-(1-clamp((age-.032)/.105))**2)*(1-smooth((age-.15)/.36));
    enemy.obj.position.set(0,.13+.31*knock,-2.5-.58*knock);
    enemy.obj.rotation.x=-.19*knock;
    const length=2.55*drive*(1-smooth(age/.105));
    trail.visible=length>.01;
    trail.position.set(0,hero.obj.position.y-.045,pos+1.16+length/2);
    trail.scale.set(1,length,1);
  }
  seal.position.set(0,.018,attack?2.5:0);
  seal.scale.setScalar((summon ? .15+.85*smooth(t/.61):1)*(attack ? .77:1));
  wave.position.set(0,.026,z);
  // Start outside the card silhouette and expand fastest on the impact frame.
  const ring=clamp(age/.27);
  wave.scale.setScalar(.39+1.11*(1-(1-ring)**2));
  wave.visible=age>=0&&age<.27;
  pillar.visible=false;
  flare.position.set(0,.62,z-(summon?1.05:0));flare.quaternion.copy(camera.quaternion);
  for(const {obj,x,z:dz,s,h} of bits){
    obj.visible=action===2&&age>=0&&age<1.35;
    if(!obj.visible)continue;
    const k=1+age*s;
    obj.position.set(x*k,.17+Math.max(0,h*age-4.9*age*age),dz*k);
    obj.rotation.set(age*s,age*h,age*x*7);
  }
  pieceMat.opacity=1-smooth((age-.58)/.77);
  if(summon){
    wave.visible=false;
    seal.scale.setScalar((.15+.85*smooth(summonTime/.34))*(1-smooth((summonTime-.76)/.24)));
    sparks.count=0;
    for(const obj of selectedAura.objects) obj.visible=true;
    selectedAura.update(summonTime);
  }else particles(age,z,attack?strength:1);
}
function renderStage(){
  renderer.render(scene,camera);
  if(action===chainIndex)chain.render(renderer,camera.aspect);
  $('time').textContent=t.toFixed(2)+' s';
  document.querySelector('progress').value=t/duration[action];
  $('status').textContent=t>=duration[action]?'COMPLETE':slow?'SLOW MOTION':'PLAYING';
}
function resize(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio,[.7,1,1.5][quality]));
  renderer.setSize(w,h,false);camera.aspect=w/h;
  camera.fov=Math.max(44,2*Math.atan(.37/camera.aspect)*180/Math.PI);
  camera.updateProjectionMatrix();
}
function replay(){last=performance.now();t=0;$('time').textContent='0.00 s';$('status').textContent='PLAYING'}
function choose(id,index,callback){
  const buttons=Array.from($(id).children);
  buttons.forEach((button,i)=>button.onclick=()=>{
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
    callback(i,button.textContent);replay();
  });
  buttons[index].click();
}
for(const [name,color] of Object.entries(palette)){
  const b=document.createElement('button');b.textContent=name;
  b.style.setProperty('--accent',color);$('attrs').append(b);
}
let combatColor=palette.Dark;
choose('attrs',0,(_,name)=>{
  if(!auras.has(name))auras.set(name,attributeEffect(scene,name,new T.Vector3(0,.07,0)));
  selectedAura=auras.get(name);
  combatColor=palette[name];
  tint.set(palette[name]).convertLinearToSRGB();
  sparks.material.color.set(palette[name]).multiplyScalar(2);
  document.body.style.setProperty('--accent',palette[name]);
});
choose('quality',1,i=>{quality=i;resize()});
for(const [label] of [...previews,["Chain"],...transfers]){
  const button=document.createElement('button');
  button.textContent=label;
  $('actions').append(button);
}
for(const [label] of impacts){
  const button=document.createElement("button");
  button.textContent=label;
  $("impacts").append(button);
}
function selectDemo(i,name){
  const isImpact=i>=impactIndex;
  const other=$(isImpact?"actions":"impacts");
  for(const b of other.children)b.setAttribute("aria-pressed","false");
  $("amount").hidden=i>=3&&!isImpact;
  document.querySelector('label[for=power]').textContent=isImpact ? i===impactIndex+3?"Recovery":"Damage" : "Attack power";
  const extra=isImpact?impacts[i-impactIndex]:transfers[i-transferIndex];
  const preview=i===chainIndex ? ["Chain","Chain",null,"#49daff"] : previews[i-3];
  $('combat').hidden=!!preview||!!extra;
  const color=extra?.[isImpact?1:3]??preview?.[3]??combatColor;
  tint.set(color).convertLinearToSRGB();
  sparks.material.color.set(color).multiplyScalar(2);
  document.body.style.setProperty('--accent',color);
  name=preview?.[1]??name;
  action=i;$('name').textContent=name;
  document.querySelector('small').textContent=String(i+1).padStart(2,"0")+'  /  FIELD TEST';
}
choose("impacts",0,(i,name)=>selectDemo(impactIndex+i,name));
choose("actions",3,selectDemo);
$('power').oninput=e=>{power=+e.target.value;$('atk').textContent=power};
$('power').onchange=()=>action>=impactIndex?replay():$('actions').children[1].click();
$('slow').onclick=()=>{slow=!slow;$('slow').setAttribute('aria-pressed',String(slow));if(t>=duration[action])replay()};
$('replay').onclick=replay;
window.addEventListener('resize',resize);
let frames=0,start=last;
renderer.setAnimationLoop(now=>{
  t=Math.min(duration[action],t+Math.min(.08,Math.max(0,now-last)/1000)*(slow ? .25:1));
  last=now;draw();frames++;
  if(now-start>500){
    $('stats').textContent=Math.round(1000*frames/(now-start))+' FPS  /  '+(action===0?selectedAura.count:action>=transferIndex?sparks.count:sequences.particleCount(action-3))+' PARTICLES';
    frames=0;start=now;
  }
});
