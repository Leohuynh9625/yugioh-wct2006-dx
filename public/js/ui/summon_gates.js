import * as T from "../vendor/three.module.min.js";

export const gates = {
  FUSION: ["Fusion",66889139,0xb258ff,0xff7e36],
  SYNCHRO: ["Synchro",286392,0x39efba,0xe3ffff],
  XYZ: ["Xyz",440556,0xffc23d,0x966aff],
  LINK: ["Link",146746,0x2194ff,0x54faff],
  RITUAL: ["Ritual",69123138,0x496cff,0xb8efff],
  PENDULUM: ["Pendulum",368382,0x24ffc1,0xff4765],
  SPECIAL: ["Special",89631139,0x50d3ff,0xffeb9a]
};
const pi=Math.PI, tau=2*pi;
const clamp=x=>Math.min(1,Math.max(0,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
const up=new T.Vector3(0,1,0);

// One field plane, one batch of strokes and one batch of travelling lights.
// All coordinates are relative to the destination slot.
export function summonGate(scene,kind,origin) {
  if(!Object.hasOwn(gates,kind)) return null;
  const [,,primary,secondary]=gates[kind];
  const colors=[primary,secondary,0xffffff].map(c=>new T.Color(c).convertLinearToSRGB());
  const floor=new T.Mesh(new T.PlaneGeometry(5.6,5.6),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{a:{value:colors[0]},b:{value:colors[1]},t:{value:0},power:{value:0}},
    vertexShader:`varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;uniform vec3 a,b;uniform float t,power;
      float line(float x){return exp(-abs(x)*48.)+.29*exp(-abs(x)*9.);}
      void main(){
        vec2 p=(v-.5)*5.6;
        float r=length(p),q=atan(p.y,p.x),d=r;
        float mixAB=.5+.5*cos(3.*q-6.*t);
        float light=.0;
        ${({
          FUSION:`float spiral=q+3.6*log(.3+r)-t*10.;
            mixAB=.5+.5*sin(spiral);
            light=(.15+.87*pow(abs(sin(spiral)),6.))*(1.-smoothstep(1.,2.2,r));`,
          SYNCHRO:`light=line(r-1.55)+line(r-1.78)*step(.28,fract(12.*q/6.283+t));`,
          XYZ:`light=line(r-1.32)+.4*line(r-1.96)*pow(abs(sin(q*4.+t*5.)),6.);
            mixAB=smoothstep(1.32,1.93,r);`,
          LINK:`d=r*cos(mod(q+.3927,.7854)-.3927);
            light=line(d-1.48)+.52*line(d-1.68)+.38*line(min(abs(p.x),abs(p.y)))*smoothstep(1.58,1.83,d);
            mixAB=.55;`,
          RITUAL:`light=line(r-1.86)+line(r-1.96)+.68*line(r-1.7)*step(.61,fract(36.*q/6.283-t));`,
          PENDULUM:`mixAB=smoothstep(-.3,.3,p.x);
            light=line(length(p*vec2(.8,1.25))-1.48)+.35*line(abs(p.x)-1.7)*(1.-smoothstep(.7,1.45,abs(p.y)));`,
          SPECIAL:`// Three successive ripples, with the last crest at contact.
            mixAB=.16+.22*cos(5.*r-7.*t);
            for(int i=0;i<3;i++){
              float age=t-.06-.225*float(i);
              float f=clamp(age/.78,0.,1.);
              float radius=1.03+1.64*f*(2.-f);
              float envelope=smoothstep(0.,.08,age)*(1.-smoothstep(.33,1.,f));
              light+=envelope*(.94*line(r-radius)+.16*exp(-abs(r-radius)*5.));
            }`
        })[kind]}
        float flash=exp(-abs(t-.62)*16.);
        light+=flash*(exp(-r*1.4)+.56*exp(-abs(p.y)*19.));
        gl_FragColor=vec4(mix(a,b,mixAB)+.18*flash,power*light*(1.-smoothstep(2.12,2.75,r)));
      }`
  }));
  floor.rotation.x=-pi/2;
  floor.position.copy(origin);floor.position.y+=.018;
  const batch=(geometry,n)=>{
    const m=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({
      transparent:true,depthWrite:false,blending:T.AdditiveBlending
    }),n);
    m.position.copy(origin);m.frustumCulled=false;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    return m;
  };
  const strokes=kind==="SPECIAL" ? null : batch(new T.CylinderGeometry(1,1,1,5,1,true),192);
  const gems=batch(new T.OctahedronGeometry(1),72);
  const batches=strokes ? [strokes,gems] : [gems];
  const objects=[floor,...batches];
  scene.add(...objects);
  const obj=new T.Object3D(),dir=new T.Vector3(),prev=new T.Vector3(),next=new T.Vector3();
  function put(m,c){
    obj.updateMatrix();
    m.setMatrixAt(m.count,obj.matrix);
    m.setColorAt(m.count++,colors[c]);
  }
  function stroke(x,y,z,X,Y,Z,w,c){
    dir.set(X-x,Y-y,Z-z);
    const len=dir.length();
    obj.position.set((x+X)/2,(y+Y)/2,(z+Z)/2);
    obj.scale.set(w,len+w*.46,w);
    obj.quaternion.setFromUnitVectors(up,dir.normalize());
    put(strokes,c);
  }
  function gem(x,y,z,s,c,h=1){
    obj.position.set(x,y,z);
    obj.scale.set(s,h*s,s);
    obj.rotation.set(0,x+y+z,0);
    put(gems,c);
  }
  function update(t){
    t=clamp(t);
    const open=smooth(t/.33),hit=Math.exp(-Math.abs(t-.62)*15),exit=smooth((t-.62)/.38);
    const alpha=open*(1-exit);
    for(const m of objects)m.visible=alpha>0;
    floor.material.uniforms.power.value=alpha*(1+hit);
    floor.material.uniforms.t.value=t;
    floor.scale.setScalar(.58+.42*open+.23*exit);
    for(const m of batches){
      m.material.opacity=m===gems ? alpha : alpha*.87;
      m.count=0;
    }
    const spin=t*tau;
    if(kind==="FUSION"||kind==="SYNCHRO"||kind==="XYZ"){
      for(let i=0;i<3;i++){
        const phase=spin+i*tau/3;
        for(let j=0;j<=52;j++){
          const f=j/52,a=phase+f*tau;
          if(kind==="FUSION"){
            const r=.27+f*1.78+smooth((t-.28)/.31)*(1-f)*1.01;
            next.set(r*Math.cos(a+spin),.13+f*f*1.55,r*Math.sin(a+spin));
          }else if(kind==="SYNCHRO"){
            const r=1.23+.16*i+.39*exit;
            next.set(r*Math.cos(a),.13+i*(1.15-.94*smooth(t/.62))+exit*i*.88,r*Math.sin(a));
          }else{
            const r=1.81-.44*hit+.35*exit;
            const angle=i*tau/3,x=Math.cos(a)*r,z=.43*Math.sin(a)*r;
            next.set(x*Math.cos(angle)-z*Math.sin(angle),1.02+.87*Math.sin(a),x*Math.sin(angle)+z*Math.cos(angle));
          }
          // Open the camera-facing side as the card enters the field.
          if(kind!=="SYNCHRO") next.y*=1-.87*smooth((t-.29)/.31)*smooth((next.z+.17)/.87);
          if(kind==="XYZ"){
            // Turn the orbital cage into flat ellipses outside the printed card.
            const flatten=smooth((t-.4)/.22);
            const radius=Math.hypot(next.x,next.z);
            const spread=1+flatten*(Math.max(radius,1.29)/radius-1);
            next.x*=spread;
            next.z*=spread;
            next.y*=1-.94*flatten;
          }
          if(j)stroke(prev.x,prev.y,prev.z,next.x,next.y,next.z,kind==="FUSION" ? .012+.063*f : .019+.018*hit,i);
          prev.copy(next);
        }
        gem(next.x,next.y,next.z,.115+.064*hit,i);
      }
    }else if(kind==="LINK"){
      for(let i=0;i<8;i++){
        const a=i*pi/4,x=Math.cos(a),z=Math.sin(a);
        const r=2.45-.76*open+.3*exit,y=.12+.23*hit;
        stroke(x*r,y,z*r,x*(r+.52),y,z*(r+.52),.022,0);
        for(const s of [-1,1]){
          const X=x*r-z*.21*s,Z=z*r+x*.21*s;
          stroke(X,y,Z,x*(r-.29),y,z*(r-.29),.052,i%2);
          stroke(X,y,Z,X,.15+1.63*(1-open),Z,.022,1);
        }
        gem(x*(r+.52),y,z*(r+.52),.086,1);
      }
    }else if(kind==="PENDULUM"){
      const a=Math.cos(spin*1.38)*.88;
      for(const s of [-1,1]){
        stroke(1.76*s,.06,0,1.76*s,2.55,0,.041,s>0?1:0);
        gem(1.76*s,2.66,0,.2,s>0?1:0,2.2);
      }
      for(let j=0;j<34;j++){
        const b=-.94+j*.055;
        stroke(1.72*Math.sin(b),2.78-1.72*Math.cos(b),-.68,1.72*Math.sin(b+.055),2.78-1.72*Math.cos(b+.055),-.68,.016,b>0?1:0);
      }
      const x=1.72*Math.sin(a),y=2.78-1.72*Math.cos(a);
      stroke(0,2.78,-.68,x,y,-.68,.026,2);
      gem(x,y,-.68,.235,2,1.55);
    }else if(kind==="RITUAL"){
      for(let i=0;i<6;i++){
        const a=spin*.36+i*pi/3,b=a+tau/3;
        stroke(1.78*Math.cos(a),.07,1.78*Math.sin(a),1.78*Math.cos(b),.07,1.78*Math.sin(b),.03,1);
        gem(1.78*Math.cos(a),.19,1.78*Math.sin(a),.12,0,2.3);
      }
    }
    for(let i=0;i<54;i++){
      const f=(i*.373+t*.85)%1,a=i*2.4-spin;
      const r=1.06+f*(.44+exit*.8);
      gem(Math.cos(a)*r,.09+f*(kind==="RITUAL"?2.7:1.5),Math.sin(a)*r,.036*Math.sin(pi*f),i%3,kind==="RITUAL"?6:2);
    }
    for(const m of batches){
      m.instanceMatrix.needsUpdate=true;
      m.instanceColor.needsUpdate=true;
    }
  }
  update(0);
  return {objects,update};
}
