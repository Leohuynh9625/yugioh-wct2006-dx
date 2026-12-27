import * as T from "../vendor/three.module.min.js";

const pi = Math.PI;
const unit = x => Math.max(0, Math.min(1, x));
const ease = x => { x = unit(x); return x*x*(3-2*x); };
const inks = {Draw:0x5ceaff, Set:0x648aff, Flip:0xffef98, Tribute:0xffb442, Banish:0xb25bff};

// The test room samples the same normalized timeline as a live visual beat.
// The caller retains ownership of the card and its textures.
export function cardMotion(scene, kind, mesh, pos, yaw, side, material = false) {
  const draw = kind === "Draw", set = kind === "Set", flip = kind === "Flip";
  const tribute = kind === "Tribute", banish = kind === "Banish";
  const sign = side ? -1 : 1;
  const color = new T.Color(material ? 0xf68aff : inks[kind]).convertLinearToSRGB();
  const base = mesh.scale.clone();
  const roll = mesh.rotation.z;
  const origin = mesh.position.clone();
  const hit = draw ? .19 : set ? .49 : flip ? .46 : tribute ? .43 : .57;
  const plane = new T.Mesh(new T.PlaneGeometry(4.6,4.6),new T.ShaderMaterial({
    uniforms:{ink:{value:color},t:{value:0},power:{value:0}},
    transparent:true, depthWrite:false, blending:banish ? T.NormalBlending : T.AdditiveBlending,
    vertexShader:`varying vec2 v;
      void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`varying vec2 v; uniform vec3 ink; uniform float t,power;
      void main(){
        vec2 p=(v-.5)*4.6;
        float r=length(p),a=atan(p.y,p.x);
        ${banish ? `
          float rim=exp(-abs(r-1.24)*24.);
          float swirl=a*3.+8.*log(r+.16)+t*18.;
          float spiral=pow(.5+.5*cos(swirl),8.)+.38*pow(.5+.5*sin(3.*swirl-r*13.),5.);
          float shell=smoothstep(.24,1.2,r)*(1.-smoothstep(1.24,1.93,r));
          vec3 c=vec3(.014,.003,.046)+ink*shell*(.38+spiral)+rim*(ink+.45);
          gl_FragColor=vec4(c,power*(1.-smoothstep(1.24,1.91,r)));
        ` : tribute ? `
          float spokes=pow(.5+.5*sin(7.*a-3.*r+6.*t),12.);
          float rays=exp(-r*1.7)*(2.+spokes*4.)+exp(-abs(p.x)*16.-abs(p.y)*1.9);
          gl_FragColor=vec4(ink+.19*exp(-r*r),rays*power*(1.-smoothstep(1.45,2.26,r)));
        ` : `
          vec2 q=abs(p)-vec2(.73,1.);
          float d=length(max(q,0.))+min(max(q.x,q.y),0.);
          float corners=smoothstep(.32,.71,abs(p.x))*smoothstep(.53,.98,abs(p.y));
          float shine=exp(-abs(p.x+.38*p.y-4.*(t-.5))*9.)*(1.-smoothstep(.0,.15,d));
          float edge=exp(-abs(d)*44.)+.5*exp(-abs(d)*7.);
          gl_FragColor=vec4(ink+.34*corners,power*(edge*(.58+corners)+shine));
        `}
      }`
  }));
  plane.rotation.order="YXZ";
  plane.rotation.set(-pi/2,yaw,0);
  plane.position.copy(pos);
  plane.position.y+=.038;
  const count=draw ? 22 : set ? 28 : 52;
  const dust=new T.InstancedMesh(new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({color:color.clone().multiplyScalar(1.6),transparent:true,
      depthWrite:false,blending:T.AdditiveBlending}),count);
  dust.frustumCulled=false;
  const spark=new T.Object3D();
  scene.add(plane,dust);

  const objects=[plane,dust];
  // Twin tapered streaks follow the same acceleration and lift as the deck copy.
  const rails=[];
  if(draw) for(const edge of [-1,1]){
    const points=[];
    for(let i=0;i<=24;i++){
      const u=i/24;
      const point=origin.clone().lerp(pos,1-(1-u)**2);
      point.y+=1.15*Math.sin(pi*u);
      point.x+=edge*.57;
      points.push(point);
    }
    const rail=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points),32,.035,6,false),
      new T.ShaderMaterial({
        uniforms:{head:{value:0},ink:{value:color}},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
        vertexShader:`varying float x;
          void main(){x=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader:`uniform float head;uniform vec3 ink;varying float x;
          void main(){float tail=head-x;
            gl_FragColor=vec4(ink+.15,step(0.,tail)*exp(-6.*tail)*(1.-smoothstep(.74,1.,head)));}`
      }));
    scene.add(rail);
    rails.push(rail);
    objects.push(rail);
  }

  function update(u) {
    u=unit(u);
    const age=u-hit, pulse=Math.exp(-Math.abs(age)*9), fade=1-ease((u-.72)/.28);
    const lift=Math.sin(pi*u);
    mesh.position.copy(pos);
    mesh.rotation.set(0,yaw,0,"YXZ");
    mesh.scale.copy(base);
    mesh.visible=true;
    if(tribute || banish) mesh.rotation.z=roll;
    if(draw){
      const f=1-Math.pow(1-u,2);
      mesh.position.lerpVectors(origin,pos,f);
      for(const rail of rails) rail.material.uniforms.head.value=f;
      mesh.position.y+=lift*1.15;
      mesh.rotation.set(-.32*lift,yaw-.48*lift,pi+.19*lift,"YXZ");
      mesh.scale.multiplyScalar(1-.64*ease((u-.62)/.38));
      plane.position.copy(mesh.position);
      plane.position.y+=.027;
      plane.quaternion.copy(mesh.quaternion);
      plane.rotateX(pi/2);
      plane.scale.setScalar(mesh.scale.x);
    }else if(set){
      const approach=1-ease(u/hit);
      mesh.position.y+=1.48*approach+.09*Math.sin(pi*unit(age/.22));
      mesh.position.z+=sign*1.64*approach;
      mesh.rotation.set(-.36*approach,yaw+approach*.42,pi,"YXZ");
    }else if(flip){
      const turn=ease((u-.07)/.78);
      mesh.position.y+=1.22*lift;
      mesh.rotation.set(.23*lift,yaw+(Math.abs(Math.cos(yaw))>.9 ? pi/2*(1-turn) : 0),pi*(1-turn),"YXZ");
    }else if(tribute){
      const release=ease((u-.17)/.55);
      mesh.position.y+=.47*ease(u/.27)+release*release*2.65;
      mesh.rotation.y+=release*.74;
      mesh.scale.multiplyScalar(1-release);
    }else {
      const pull=ease((u-.19)/.52);
      mesh.position.y+=.54*ease(u/.23)*(1-pull);
      mesh.rotation.y+=pull*pull*pi*1.24;
      mesh.scale.multiplyScalar(1-pull);
      plane.scale.setScalar(.01+ease(u/.23)*(1-ease((u-.62)/.36)));
    }
    if(((tribute||banish) && u>=.72) || (draw && u===1)) mesh.visible=false;
    plane.material.uniforms.t.value=u;
    plane.material.uniforms.power.value=banish ? fade : fade*(pulse*1.5+lift*.48);
    dust.material.opacity=fade;
    for(let i=0;i<count;i++){
      const seed=(i*.618034)%1, h=(i*.373)%1, a=i*2.39996;
      const v=unit((u-(draw ? 0 : set ? .4 : .04)-h*.22)/(set ? .38 : .72));
      const size=(.012+.024*seed)*Math.sin(pi*v);
      const angle=a+(tribute?4:banish?-5:0)*v;
      const r=banish ? 2.1*(1-v) : tribute ? (1.15+.32*h)*(1-v*v) : .8+v*(.52+seed);
      spark.position.copy(pos);
      spark.position.x+=Math.cos(angle)*r;
      spark.position.z+=Math.sin(angle)*r;
      spark.position.y+=.09+(tribute?3.9*v*v:banish?(1-v)*(.4+h):(.34+h)*Math.sin(pi*v));
      if(draw){
        const f=unit(u-.32*seed);
        spark.position.lerpVectors(origin,pos,1-(1-f)**2);
        spark.position.x+=(i%2?1:-1)*(.44+.34*h);
        spark.position.y+=1.15*Math.sin(pi*f);
      }
      spark.rotation.set(0,-angle,tribute ? .18 : draw ? .97 : pi/2);
      spark.scale.set(size,size*(tribute ? 8 : draw ? 6 : 3),size);
      spark.updateMatrix();
      dust.setMatrixAt(i,spark.matrix);
    }
    dust.instanceMatrix.needsUpdate=true;
  }
  return {update,objects,count};
}
