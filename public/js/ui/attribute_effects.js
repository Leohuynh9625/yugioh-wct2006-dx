import * as T from "../vendor/three.module.min.js";

const pi=Math.PI, tau=2*pi;
const clamp=x=>Math.max(0,Math.min(1,x));
const noise=x=>Math.abs(Math.sin(x*323.17+47.8)*317.57)%1;
const styles={
  FIRE:   [0xff4217,0xffde65,17],
  WATER:  [0x128fff,0x98ffff,10],
  WIND:   [0x21de98,0xbaffef,6],
  EARTH:  [0xec7831,0xffcf72,11],
  LIGHT:  [0xffe791,0xffffff,12],
  DARK:   [0x7322da,0xd889ff,9],
  DIVINE: [0xffac17,0xffffab,7]
};

// Two draw calls per summon. All ribbons share one indexed surface, and all
// airborne pieces share a second geometry. No textures or per-card caches.
export function attributeEffect(scene,attribute,origin) {
  const kind=String(attribute || "").toUpperCase();
  if(!Object.hasOwn(styles,kind)) return null;
  const [rim,core,lines]=styles[kind];
  const dark=kind==="DARK", earth=kind==="EARTH", water=kind==="WATER";
  const steps=32, count=earth?42:68;
  const geometry=new T.BufferGeometry();
  const coords=new T.BufferAttribute(new Float32Array(lines*(steps+1)*6),3);
  coords.setUsage(T.DynamicDrawUsage);
  const uv=[],index=[];
  for(let i=0;i<lines;i++) for(let j=0;j<=steps;j++){
    uv.push(0,j/steps,1,j/steps);
    const a=2*(i*(steps+1)+j);
    if(j<steps) index.push(a,a+1,a+2,a+2,a+1,a+3);
  }
  geometry.setAttribute("position",coords);
  geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(index);
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    blending:dark?T.NormalBlending:T.AdditiveBlending,
    uniforms:{rim:{value:new T.Color(rim).convertLinearToSRGB()},core:{value:new T.Color(core).convertLinearToSRGB()},alpha:{value:0}},
    vertexShader:`varying vec2 v;
      void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`varying vec2 v;uniform vec3 rim,core;uniform float alpha;
      void main(){
        float d=abs(v.x*2.-1.);
        float tail=smoothstep(0.,.09,v.y)*(1.-smoothstep(.68,1.,v.y));
        float body=1.-smoothstep(.05,1.,d);
        vec3 color=mix(rim,core,exp(-d*9.));
        ${dark ? `color=mix(vec3(.022,.008,.048),rim,smoothstep(.05,.7,d))+core*exp(-abs(d-.69)*26.);
        body=1.-smoothstep(.7,1.,d);` : ""}
        gl_FragColor=vec4(color,alpha*body*tail);
      }`
  });
  const ribbons=new T.Mesh(geometry,mat);
  const shards=new T.InstancedMesh(earth?new T.DodecahedronGeometry(1):water?
    new T.SphereGeometry(1,8,6):new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({transparent:true,depthWrite:false,
      blending:earth?T.NormalBlending:T.AdditiveBlending}),count);
  if(earth){
    // Bake a key light into each rock facet so the chips read against the seal.
    const normal=shards.geometry.getAttribute("normal");
    const colors=[];
    for(let i=0;i<normal.count;i++){
      const light=.26+.74*Math.max(0,normal.getY(i)*.8+normal.getZ(i)*.6);
      colors.push(light,light,light);
    }
    shards.geometry.setAttribute("color",new T.Float32BufferAttribute(colors,3));
    shards.material.vertexColors=true;
  }
  const objects=[ribbons,shards];
  for(const obj of objects){
    obj.position.copy(origin);
    obj.frustumCulled=false;
    scene.add(obj);
  }
  const dummy=new T.Object3D();
  for(let i=0;i<count;i++)shards.setColorAt(i,new T.Color(earth?0x714634:rim).lerp(new T.Color(core),noise(i)));
  function update(t){
    t=clamp(t);
    // Contact is fixed at .48, the same frame as the normal-summon landing.
    const rise=clamp(t/.48),out=clamp((t-.48)/.52);
    const bloom=Math.sin(pi*rise*.5)*(.55+.45*rise);
    const fade=1-out*out,impact=Math.exp(-Math.abs(t-.48)*12);
    for(const obj of objects) obj.visible=t>0 && t<1;
    mat.uniforms.alpha.value=bloom*fade*(dark?1:1.18+.33*impact);
    for(let i=0;i<lines;i++){
      const seed=noise(i),base=tau*i/lines;
      for(let j=0;j<=steps;j++){
        const f=j/steps;
        let a=base,r=1.1,y=.04,w=.16,dy=0;
        switch(kind){
          case "FIRE":
            a+=.19*Math.sin(f*8-t*12+base)*f;
            r+=.23*seed+.4*out;
            y+=f*(.85+seed*1.94)*bloom*(1-.45*out);
            w=.42*(1-f*f)*(.75+.25*Math.sin(18*t+i));
            break;
          case "WATER":
            a+=f*(.74+.57*seed)+t*.78;
            r+=(.46+.49*seed)*Math.sin(f*pi)+.55*out;
            y+=Math.sin(f*pi)*(.6+seed)*bloom*fade;
            w=.31*(1-.64*f);
            break;
          case "WIND":
            a+=f*4.7+t*6;
            r=.94+.87*f+.34*out;
            y+=f*(1.74+.48*seed)*bloom+.18*(i%3);
            dy=.15*(1-.55*f); w=0;
            break;
          case "EARTH":
            r=.76+f*(.6+1.12*seed)*bloom;
            a+=.15*noise(i*100+Math.floor(j/4));
            w=(.09+.08*impact)*(1-.76*f);
            break;
          case "LIGHT":
            r=1.15+f*(.5+seed)*bloom;
            y+=f*(1.1+1.65*seed)*bloom;
            w=(.15+.24*impact)*(1-.9*f);
            break;
          case "DARK":
            a+=f*2.35-t*3.7;
            r=1.26+.46*Math.sin(pi*f)-.22*f*f+.29*out;
            y+=f*(1.55+seed)*bloom;
            w=.42*Math.sin(pi*f);
            break;
          case "DIVINE":
            if(i===0){
              a=tau*f;
              r=1.52+.19*impact;
              y+=2.35*bloom+.25*out;
              w=0;dy=.09;
            }else{
              const jitter=Math.floor(t*14);
              a+=(noise(i*43+j+jitter)-.5)*.33;
              r+=.69*f+.35*noise(j*4+i+jitter);
              y+=f*(2.9+seed)*bloom;
              w=.077+.12*impact;
            }
            break;
        }
        const x=Math.cos(a)*r,z=Math.sin(a)*r;
        // Keep the near edge below the artwork from the arena camera.
        if (!earth && !(kind==="DIVINE" && i===0)) y*=1-.78*clamp(z/.95);
        const dx=-Math.sin(a)*w,dz=Math.cos(a)*w;
        const k=2*(i*(steps+1)+j);
        coords.setXYZ(k,x-dx,y-dy,z-dz);
        coords.setXYZ(k+1,x+dx,y+dy,z+dz);
      }
    }
    coords.needsUpdate=true;
    shards.material.opacity=fade*bloom;
    for(let i=0;i<count;i++){
      const seed=noise(i),h=noise(i+92),u=clamp((t-.36-h*.14)/.5);
      let a=i*2.4,r=1.02+u*(.56+seed),y=.1+u*(1+seed*2);
      let size=(.016+.024*h)*Math.sin(pi*u),stretch=2;
      if(earth){
        y=.12+4*u*(1-u)*(.26+seed*1.25);
        size*=5;stretch=1.55;
      }else if(water){
        y=.12+4*u*(1-u)*(.8+seed*1.45);
        size*=1.6;stretch=1;
      }else if(kind==="WIND"||dark){
        a+=u*(dark?-4:5);
        if(dark)r=1.85-u*1.36;
      }else if(kind==="LIGHT"){
        size*=1.72;stretch=3.7;
      }else if(kind==="DIVINE")stretch=6;
      dummy.position.set(Math.cos(a)*r,y,Math.sin(a)*r);
      dummy.scale.set(size,size*stretch,size);
      dummy.rotation.set(earth?u*8:0,-a,earth?seed*9:kind==="WIND"?1.28:-.25);
      dummy.updateMatrix();
      shards.setMatrixAt(i,dummy.matrix);
    }
    shards.instanceMatrix.needsUpdate=true;
  }
  update(0);
  return {objects,update,count};
}
