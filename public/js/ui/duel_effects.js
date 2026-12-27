import * as T from "../vendor/three.module.min.js";
import { fragments } from "./dx_shaders.js";

const clamp = x => Math.max(0, Math.min(1, x));
function smooth(x) {
  x = clamp(x);
  return x*x*(3-2*x);
}
const colors = { DARK:0xb893ff, LIGHT:0xfff2ad, FIRE:0xff7045, WATER:0x45caff,
  WIND:0x55f5bb, EARTH:0xf2ae68, DIVINE:0xffd245 };
const tint = (card, fallback) => colors[String(card?.attribute).toUpperCase()] ?? fallback;

function dispose(obj) {
  obj.removeFromParent();
  obj.geometry.dispose();
  if (obj.isInstancedMesh) obj.dispose();
  for (const m of new Set([].concat(obj.material))) m.dispose();
  // Texture ownership stays with ThreeArena.
}

function sprite(scene, kind, color, size) {
  const material = new T.ShaderMaterial({
    uniforms: { ink:{value:new T.Color(color).convertLinearToSRGB()}, time:{value:0}, flash:{value:1} },
    vertexShader: `varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 v; uniform vec3 ink; uniform float time,flash;
      const float focusTime=0.;
      ${fragments[kind]}`,
    transparent:true, depthWrite:false, side:T.DoubleSide, blending:T.AdditiveBlending
  });
  const sprite = new T.Mesh(new T.PlaneGeometry(size,size),material);
  sprite.rotation.x = -Math.PI/2;
  scene.add(sprite);
  return sprite;
}

// One draw call for all 96 fragments. Each triangle samples its original UVs.
function fracture(texture, width, height) {
  const points = [], uv = [], pieces = [];
  const grid = Array.from({length:9}, (_,j) => Array.from({length:7}, (_,i) => [
    (i+(i && i<6 ? Math.random()*.6-.3 : 0))/6,
    (j+(j && j<8 ? Math.random()*.6-.3 : 0))/8
  ]));
  function triangle(a,b,c) {
    const x = ((a[0]+b[0]+c[0])/3-.5)*width;
    const z = (.5-(a[1]+b[1]+c[1])/3)*height;
    const local = [a,b,c].map(([u,v]) => {
      uv.push(u,v);
      points.push(0,0,0);
      return new T.Vector3((u-.5)*width-x,0,(.5-v)*height-z);
    });
    pieces.push({x,z,local,spin:1+Math.random()*4,lift:2+Math.random()*4});
  }
  for(let j=0;j<8;j++) for(let i=0;i<6;i++) {
    const [a,b] = grid[j].slice(i), [c,d] = grid[j+1].slice(i);
    triangle(a,b,c);
    triangle(c,b,d);
  }
  const geometry = new T.BufferGeometry();
  const pos = new T.Float32BufferAttribute(points,3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute("position",pos);
  geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  const mesh = new T.Mesh(geometry,new T.MeshBasicMaterial({
    map:texture, side:T.DoubleSide, transparent:true, depthWrite:false
  }));
  mesh.frustumCulled = false;
  const rot = new T.Euler(), q = new T.Quaternion(), p = new T.Vector3();
  mesh.userData.animate = u => {
    let i = 0;
    for(const {x,z,local,spin,lift} of pieces) {
      const k = 1+u*spin;
      const y = Math.max(0,lift*u-5*u*u);
      q.setFromEuler(rot.set(u*spin,u*lift,u*x*7));
      for(const vertex of local) {
        p.copy(vertex).applyQuaternion(q);
        pos.setXYZ(i++,p.x+x*k,p.y+y,p.z+z*k);
      }
    }
    pos.needsUpdate = true;
    mesh.material.opacity = 1-smooth((u-.46)/.54);
  };
  return mesh;
}

export class DuelEffects {
  constructor(arena) {
    this.arena = arena;
    this.jobs = new Set();
  }

  play(duration, update, objects, delay=0) {
    const job = {start:performance.now()+delay, duration, update, objects};
    this.jobs.add(job);
    update(0);
  }

  tick(now) {
    for(const job of this.jobs) {
      if(now < job.start) continue;
      const elapsed = Math.min(now-job.start,job.duration);
      const cancelled = job.update(elapsed) === false;
      if(cancelled || elapsed >= job.duration) {
        job.objects.forEach(dispose);
        this.jobs.delete(job);
      }
    }
  }

  destroy() {
    for(const job of this.jobs) job.objects.forEach(dispose);
    this.jobs.clear();
  }

  burst(pos, color, speed, summon=false, power=1) {
    const {scene,camera} = this.arena;
    const wave = sprite(scene,"wave",color,6);
    const flare = sprite(scene,"flare",color,4);
    wave.position.set(pos.x,.065,pos.z);
    flare.position.set(pos.x,pos.y+.25,pos.z);
    const sparks = new T.InstancedMesh(new T.OctahedronGeometry(1),
      new T.MeshBasicMaterial({color,transparent:true,depthWrite:false,blending:T.AdditiveBlending}),80);
    sparks.frustumCulled = false;
    sparks.position.copy(pos);
    scene.add(sparks);
    const temp = new T.Object3D();
    const seeds = Array.from({length:sparks.count},()=>[Math.random()*6.283,Math.random(),Math.random()]);
    this.play(500*speed, ms => {
      const t = ms/(1000*speed), k = clamp(t/.27);
      wave.scale.setScalar(.46+.81*(1-(1-k)**2));
      wave.visible = k<1;
      wave.material.uniforms.time.value = t;
      wave.material.uniforms.flash.value = Math.exp(-5*t)*power;
      flare.quaternion.copy(camera.quaternion);
      flare.material.uniforms.flash.value = Math.exp(-11*t)*power;
      const u = t*2;
      seeds.forEach(([a,b,c],i) => {
        const r = summon ? .7+b*.8 : u*(3-1.3*u)*(.4+b)*power;
        const y = summon ? u*(1+3*c) : Math.max(0,u*(2+5*c)-5*u*u);
        temp.position.set(Math.cos(a)*r,y,Math.sin(a)*r);
        const size = (.013+.022*b)*(1-u);
        temp.scale.set(size,size*(summon?5:2),size);
        temp.rotation.z = summon ? 0 : a;
        temp.updateMatrix();
        sparks.setMatrixAt(i,temp.matrix);
      });
      sparks.instanceMatrix.needsUpdate = true;
    },[wave,flare,sparks]);
  }

  summon(key, card, beatMs) {
    const {cardMeshes,scene} = this.arena;
    const entry = cardMeshes.get(key);
    if(!entry) return;
    const {mesh,targetPos:pos,targetRotY:yaw} = entry;
    const color = tint(card,0x72dfff);
    const seal = sprite(scene,"seal",color,4.65);
    const pillar = sprite(scene,"pillar",color,4);
    seal.position.set(pos.x,.055,pos.z);
    pillar.position.set(pos.x,2,pos.z-.86);
    pillar.rotation.x = 0;
    const delay = Math.min(beatMs*.22,(entry.spawnDelay ?? 0)*1000);
    entry.spawnDelay = 0;
    let landed = false;
    this.play(beatMs, ms => {
      if(cardMeshes.get(key)!==entry) return false;
      const u = clamp((ms-delay)/(beatMs-delay));
      const drop = smooth(u/.48);
      mesh.position.copy(pos);
      mesh.position.y += 3.3*(1-drop);
      mesh.rotation.set(0,yaw-.55*(1-drop),entry.targetRotZ);
      mesh.scale.setScalar(entry.baseScale);
      mesh.visible = ms>=delay;
      seal.scale.setScalar((.15+.85*smooth(u/.34))*(1-smooth((u-.76)/.24)));
      seal.material.uniforms.time.value = u*1.6;
      pillar.material.uniforms.flash.value = Math.sin(Math.PI*u)*.85;
      pillar.material.uniforms.time.value = u*1.6;
      if(drop===1 && !landed) {
        landed = true;
        this.burst(pos,color,beatMs/520,true);
      }
    },[seal,pillar]);
  }

  shatter(mesh, pos, yaw, colorCard, delay, speed, sound) {
    const {width,depth} = mesh.geometry.parameters;
    const shards = fracture(mesh.userData.frontMat.map,width,depth);
    shards.position.set(pos.x,.09,pos.z);
    shards.rotation.y = yaw;
    shards.visible = false;
    this.arena.scene.add(shards);
    let broken = false;
    this.play(790*speed, ms => {
      const u = ms/(790*speed);
      if(u<.26) {
        mesh.position.x = pos.x+.042*Math.sin(u*95);
        mesh.userData.frontMat.emissive.setHex(0xff4233);
        mesh.userData.frontMat.emissiveIntensity = u*2;
        return;
      }
      if(!broken) {
        broken = true;
        mesh.visible = false;
        shards.visible = true;
        this.burst(shards.position,tint(colorCard,0xff536c),speed);
        sound?.();
      }
      shards.userData.animate((u-.26)/.74);
    },[mesh,shards],delay*1000);
  }

  attack(attKey, defSide, defZone, opts) {
    const {scene,cardMeshes,zoneMap} = this.arena;
    const a = cardMeshes.get(attKey);
    const direct = defZone == null;
    const defKey = defSide+"-monsters-"+defZone;
    const d = direct ? null : cardMeshes.get(defKey);
    const dest = direct ? new T.Vector3((a?.targetPos.x || 0)*.35,.65,defSide===1?-5.85:5.85)
      : d?.targetPos || zoneMap.get(defKey)?.group.position;
    if(!a || !dest) { opts.onHit?.(); return; }
    const start = a.targetPos;
    const dir = dest.clone().sub(start);
    dir.y = 0;
    const distance = dir.length();
    dir.normalize();
    // Contact along a diagonal occurs when the last separating axis closes.
    function extents(entry) {
      const {width,depth} = entry.mesh.geometry.parameters;
      const sideways = Math.abs(Math.sin(entry.targetRotY))>.5;
      return (sideways ? [depth,width] : [width,depth]).map(v=>v*entry.baseScale/2);
    }
    const [ax,az] = extents(a), [dx,dz] = extents(d || a);
    const edge = direct ? 0 : Math.min(distance,(ax+dx)/Math.max(.001,Math.abs(dir.x)),(az+dz)/Math.max(.001,Math.abs(dir.z)));
    const end = dest.clone().addScaledVector(dir,-edge);
    const hit = end.clone().addScaledVector(dir,edge*.5);
    if (!direct) {
      // Center the flash on the shared edge, including sideways defenders.
      hit.x = (Math.max(end.x-ax,dest.x-dx)+Math.min(end.x+ax,dest.x+dx))/2;
      hit.z = (Math.max(end.z-az,dest.z-dz)+Math.min(end.z+az,dest.z+dz))/2;
    }
    const color = tint(opts.card,0xffb963);
    const speed = opts.speedMul || 1;
    const strength = .7+Math.min(5000,Math.max(0,Number(opts.atk)||0))/6000;
    const trail = sprite(scene,"trail",color,1);
    trail.rotation.order = "YXZ";
    trail.rotation.y = Math.atan2(-dir.x,-dir.z);
    const origin = a.mesh.position.clone();
    let struck = false;
    this.play(580*speed, ms => {
      // Even on a slow frame, show the contact pose before starting recoil.
      const elapsed = ms/(1000*speed);
      const t = !struck && elapsed>=.27 && elapsed<.52 ? .27 : elapsed;
      const age = t-.27;
      const wind = smooth(t/.18);
      const dash = clamp((t-.18)/.09);
      const drive = dash*(.15+.85*dash);
      const back = clamp((age-.026)/.245);
      const recoil = 1-(1-back)**3;
      const lift = wind*(1-drive)+Math.sin(Math.PI*back);
      const pull = .56*strength*wind*(1-drive)+.1*Math.sin(Math.PI*clamp((age-.13)/.18))**2;
      const m = a.mesh;
      if(cardMeshes.get(attKey)===a) {
        m.position.lerpVectors(origin,start,wind).lerp(end,drive*(1-recoil)).addScaledVector(dir,-pull);
        m.position.y += .63*lift;
        m.rotation.set(.28*lift,a.targetRotY-.14*lift,a.targetRotZ+.12*lift);
        m.scale.setScalar(a.baseScale);
        m.userData.frontMat.emissiveIntensity = 0;
      }
      const length = 2.15*drive*(1-smooth(age/.055));
      trail.visible = length>.01 && cardMeshes.get(attKey)===a;
      trail.scale.set(1.62,length,1);
      trail.position.copy(m.position).addScaledVector(dir,-.9-length/2);
      trail.position.y += .035;
      if(!struck && age>=0) {
        struck = true;
        this.burst(hit,color,speed,false,strength);
        this.arena.shake(.12*strength);
        opts.onHit?.();
      }
      if(d && cardMeshes.get(defKey)===d && !d.lift && !d.drop && age>=0) {
        const knock = strength*(1-(1-clamp((age-.016)/.055))**2)*(1-smooth((age-.075)/.19));
        d.mesh.position.copy(d.targetPos).addScaledVector(dir,.44*knock);
        d.mesh.position.y += .27*knock;
        d.mesh.rotation.x = -.19*knock;
      }
    },[trail]);
  }
}
