import * as T from './vendor/three.module.min.js';

export const previews = [
  ['Spell','Spell activation',55144522,'#32f4ac',1.8],
  ['Trap','Trap activation',44095762,'#df65ff',1.6],
  ['Monster','Monster effect',71413901,'#ffcc51',1.75],
  ['Target','Target lock',14087893,'#4edbff',2.1],
  ['Negate','Negate',55144522,'#ff485e',1.85],
  ['Equip','Equip',40619825,'#62ffda',2.45]
];
const ease = x => {x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)};
const pi=Math.PI;
export function createPreviews({scene,plane,card,loader,hero,seal,wave,flare,pillar,trail,particles,sparks,camera,clock,center,pulse,uniforms}){
  const cards=new Map();
  for(const [,,id] of previews)if(!cards.has(id))cards.set(id,card(id).obj);
  const back=loader.load('/assets/card_back.png');
  back.colorSpace=T.SRGBColorSpace;
  const reverse=new T.Mesh(new T.PlaneGeometry(1.6,2.33),new T.MeshBasicMaterial({map:back}));
  reverse.rotation.x=pi/2;
  reverse.position.y=-.035;
  cards.get(44095762).add(reverse);
  const intensity=uniforms.intensity={value:0};
  const shine=uniforms.shine={value:0};
  const edge=plane(2.5,3.24,`uniform float intensity,shine;
  void main(){
    vec2 p=(v-.5)*vec2(2.5,3.24);
    vec2 d=abs(p)-vec2(.81,1.18);
    float r=abs(max(d.x,d.y));
    float head=pow(.5+.5*cos(2.*atan(p.y,p.x)-time*10.),6.);
    float border=(exp(-r*74.)+.33*exp(-r*10.))*(.6+2.*head);
    float gloss=exp(-abs(p.y+.35*p.x+1.6-3.2*fract(time*1.3))*13.)*step(max(d.x,d.y),0.);
    float art=exp(-3.8*length(p-vec2(0.,.21)));
    gl_FragColor=vec4(ink+.19,intensity*(border+.36*gloss+shine*art));
  }`);
  edge.position.y=.05;
  const mark=plane(4.6,4.6,`uniform float intensity;
  void main(){
    vec2 p=(v-.5)*4.6;
    float r=length(p),a=atan(p.y,p.x);
    float ticks=step(.78,fract(a*12.7324+time*.7))*step(abs(r-1.36),.065);
    float arcs=step(.14,fract(a*1.27324-time*.35))*exp(-abs(r-1.48)*65.);
    float crosshair=exp(-min(abs(p.x),abs(p.y))*42.)*smoothstep(.45,.75,r)*(1.-smoothstep(1.55,1.7,r));
    float pointers=step(abs(r-1.13)+1.7*min(abs(p.x),abs(p.y)),.15);
    gl_FragColor=vec4(ink+.15,intensity*(ticks*.68+arcs+crosshair+pointers+exp(-abs(r-1.24)*95.)));
  }`);
  const stop=plane(3.5,3.5,`uniform float intensity;
  void main(){
    vec2 p=(v-.5)*3.5;
    float r=length(p);
    float d=min(abs(r-1.03),max(abs(p.x-p.y)*.707,r-1.03));
    float band=1.-smoothstep(.055,.077,d);
    gl_FragColor=vec4(ink+vec3(.1,.04,.04),intensity*(band+.56*exp(-d*10.)));
  }`);
  // A thin travelling pulse for targeting, two interwoven strands for equipment.
  const links=[0,1].map(i=>{
    const curve=new T.QuadraticBezierCurve3(new T.Vector3(-2,.27,1.55),
      new T.Vector3(0,2.15,0),new T.Vector3(2,.28,-1.55));
    const geo=new T.TubeGeometry(curve,80,i ? .028:.04,8,false);
    const mat=new T.ShaderMaterial({
      uniforms:{...uniforms,limit:{value:0},strand:{value:i},equip:{value:0}},
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,
      vertexShader:`varying float u;uniform float time,strand,equip;
      void main(){
        u=uv.x;vec3 p=position;
        float a=u*19.-time*6.+strand*3.14159;
        p+=equip*.16*sin(u*3.14159)*vec3(.6*cos(a),sin(a),.8*cos(a));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
      fragmentShader:`varying float u;uniform vec3 ink;uniform float intensity,limit,time;
      void main(){
        if(u>limit)discard;
        float hot=pow(.5+.5*cos(25.*u-time*16.),5.);
        gl_FragColor=vec4(ink+hot*.72,intensity*(.63+hot));
      }`
    });
    const m=new T.Mesh(geo,mat);scene.add(m);return m;
  });
  const bead=new T.Mesh(new T.OctahedronGeometry(.12),new T.MeshBasicMaterial({color:0xffffff}));
  scene.add(bead);
  stop.material.depthTest=false;
  const fragment=new T.Object3D();
  const path=links[0].geometry.parameters.path;
  function reset(){
    for(const obj of cards.values())obj.visible=false;
    for(const obj of [mark,stop,edge,bead,...links])obj.visible=false;
    sparks.position.set(0,0,0);sparks.quaternion.identity();
  }
  function draw(i,t){
    reset();
    const [,,id,,duration]=previews[i],src=cards.get(id);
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
    flare.scale.setScalar(monster ? .65 :.75);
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
      mark.scale.setScalar(1.55-.65*ease((t-.38)/.48));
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
        for(let j=0;j<sparks.count;j++){
          const a=j*2.39996,r=1.03+u*(1.4+.6*Math.sin(7*a));
          const slash=(j/sparks.count-.5)*1.47;
          fragment.position.set(j%4?r*Math.cos(a):slash+u*Math.cos(a),
            (j%4?r*Math.sin(a):slash+u*Math.sin(a))-u*u,Math.sin(a)*u);
          fragment.scale.set(.04,.12,.03).multiplyScalar(1-u);
          fragment.rotation.z=a+u*7;fragment.updateMatrix();
          sparks.setMatrixAt(j,fragment.matrix);
        }
        sparks.instanceMatrix.needsUpdate=true;
      }
      stop.visible=t>=.32&&age<.07;
      stop.position.set(0,src.position.y+.36,.16);
      stop.quaternion.copy(camera.quaternion);
      stop.scale.setScalar((1.45-.45*ease((t-.32)/.17))*(1-ease(age/.07)));
    }
  }
  return {draw,reset};
}
