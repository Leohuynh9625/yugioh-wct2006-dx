import { summonGate } from "./summon_gates.js";
import { attributeEffect } from "./attribute_effects.js";
import { cardMotion } from "./card_motion.js";
import * as T from "../vendor/three.module.min.js";
import { activationShaders, strand, scatter } from "./activation_shaders.js";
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

function alignCardEdge(edge, mesh) {
  edge.position.copy(mesh.position);
  edge.quaternion.copy(mesh.quaternion);
  // Keep the glow above the visible side even for face-down cards.
  edge.translateY(Math.cos(mesh.rotation.z) < 0 ? -.033 : .033);
  edge.rotateX(-Math.PI/2);
  edge.scale.set(2.16,2.64,1).multiplyScalar(mesh.scale.x);
}

function sprite(scene, kind, color, size) {
  const material = new T.ShaderMaterial({
    uniforms: { ink:{value:new T.Color(color).convertLinearToSRGB()}, time:{value:0}, flash:{value:1}, intensity:{value:0}, shine:{value:0} },
    vertexShader: `varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 v; uniform vec3 ink; uniform float time,flash;
      const float focusTime=0.;
      ${fragments[kind] ?? activationShaders[kind]}`,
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

  moveCard(kind, mesh, pos, yaw, side, duration, {entry, key, delay=0, material=false}={}) {
    const motion = cardMotion(this.arena.scene, kind, mesh, pos, yaw, side, material);
    // Set and Flip borrow the slot. Departing cards and deck copies belong to the job.
    if (entry) entry.spawnDelay = 0;
    else motion.objects.push(mesh);
    this.play(duration, elapsed => {
      if (entry && this.arena.cardMeshes.get(key) !== entry) return false;
      motion.update(elapsed / duration);
    }, motion.objects, delay);
  }

  placeCard(kind, side, row, zone, duration) {
    const key = [side,row,zone].join("-");
    const entry = this.arena.cardMeshes.get(key);
    if (!entry) return;
    if (kind === "Flip") this.arena.recentFlipUntil.set(key, performance.now()+duration);
    this.moveCard(kind,entry.mesh,entry.targetPos,entry.targetRotY,side,duration,{entry,key});
  }

  point(ref) {
    if (!ref) return null;
    const key = `${ref.owner}-${ref.row}-${ref.zone}`;
    const zone = this.arena.zoneMap.get(key);
    if (!zone) return null;
    const pos = zone.group.position.clone();
    pos.y = .12;
    return {key,pos,entry:this.arena.cardMeshes.get(key)};
  }

  declareCard(card, ms) {
    const art = card?.artId || card?.id;
    if (!art) return;
    const {scene, camera} = this.arena;
    const mesh = this.arena._makeCardMesh(art);
    mesh.castShadow = false;
    scene.add(mesh);
    this.play(ms, elapsed => {
      const t = elapsed / ms;
      const lift = smooth(t / .22) * smooth((1 - t) / .22);
      mesh.position.set(0, .2 + 2.1 * lift, 0);
      mesh.quaternion.copy(camera.quaternion);
      mesh.rotateX(Math.PI / 2);
      mesh.rotateZ(-.75 * (1 - lift));
      mesh.scale.setScalar(1.65 * lift);
      mesh.visible = lift > 0;
    }, [mesh]);
  }

  attackCharge(ev, ms) {
    this.cardGlow(ev.attackerOwner + "-monsters-" + ev.attackerZone, 0xff1020, ms);
  }

  cardGlow(key, color, ms, reverse = false) {
    const {scene, cardMeshes} = this.arena;
    const entry = cardMeshes.get(key);
    if (!entry) return;
    const edge = sprite(scene, "edge", color, 1);
    this.play(ms, elapsed => {
      if (cardMeshes.get(key) !== entry) return false;
      const t = elapsed / ms;
      alignCardEdge(edge, entry.mesh);
      edge.material.uniforms.time.value = (reverse ? ms - elapsed : elapsed) / 550;
      edge.material.uniforms.intensity.value = smooth(t / .12) * smooth((1 - t) / .25);
    }, [edge]);
  }

  activate(ev,kind,ms) {
    const {scene,cardMeshes} = this.arena;
    const trap = kind === "trap", monster = kind === "monster";
    const color = trap ? 0xdf65ff : monster ? 0xffcc51 : 0x32f4ac;
    const field = this.point(ev.source);
    const art = ev.card?.artId ?? ev.card?.id;
    let entry = field?.entry;
    const flip = ev.fromSet || entry?.wasFaceDown;
    if (field && art && ["backrow","field"].includes(ev.source.row) &&
        (!entry || entry.wasFaceDown)) {
      const {owner,row,zone} = ev.source;
      this.arena.syncSingleSlot(owner,row,zone,{
        uid:entry?.uid ?? "tmp_activate_"+field.key, card:ev.card, faceDown:false, pos:"ATK"
      },false);
      entry = cardMeshes.get(field.key);
      if (entry) entry.spawnDelay = 0;
    }
    const onBoard = entry && !entry.wasFaceDown && (!art || art===entry.artId);
    const pos = field?.pos ?? new T.Vector3(0,.22,ev.owner===1 ? -.9 : .9);
    // A public effect can resolve from the hand or graveyard, or after paying a cost.
    // Use a short-lived display instead of altering the card occupying that slot.
    const objects = [];
    let mesh;
    if (onBoard) mesh = entry.mesh;
    else if (art) {
      mesh = this.arena._makeCardMesh(art);
      scene.add(mesh);
      objects.push(mesh);
    } else return;
    const edge = sprite(scene,"edge",color,1);
    const pillar = sprite(scene,"pillar",color,3.4);
    objects.push(edge,pillar);
    const yaw = onBoard ? entry.targetRotY : ev.owner===1 ? Math.PI : 0;
    const base = onBoard ? entry.targetPos : pos;
    const impact = trap ? .22 : monster ? .30 : .267;
    const shader = edge.material.uniforms;
    let fired = false;
    this.play(ms, elapsed => {
      const u = elapsed/ms, age = u-impact;
      const fade = 1-smooth((u-.72)/.28);
      const lift = smooth(u/impact)*fade;
      const turn = flip ? smooth((u-.035)/(impact-.035)) : 1;
      if (onBoard && cardMeshes.get(field.key)!==entry) return false;
      mesh.position.copy(base);
      mesh.position.y += (monster ? .3 : .81)*lift + (turn < 1 ? .8*Math.sin(Math.PI*turn) : 0);
      mesh.rotation.set((monster ? .18 : .39)*lift,yaw,Math.PI*(1-turn));
      if (!onBoard) mesh.scale.setScalar(field ? 1 : Math.min(1,lift*2));
      alignCardEdge(edge, mesh);
      shader.time.value = u*1.75;
      shader.intensity.value = smooth(u/.16)*fade;
      shader.shine.value = monster && age>=0 ? 1.4*Math.exp(-age*11) : 0;
      pillar.visible = trap && age>=0 && age<.32;
      pillar.rotation.x = 0;
      pillar.position.set(pos.x,1.7,pos.z-.88);
      pillar.material.uniforms.time.value = u*1.6;
      pillar.material.uniforms.flash.value = Math.max(0,1-age/.32);
      if (monster && !fired && age>=0) {
        fired = true;
        this.burst(mesh.position,color,Math.min(1,ms/780),false,.7);
      }
    },objects);
  }

  connect(source,target,ms,equip=false) {
    const from = this.point(source), to = this.point(target);
    if (!to) return;
    const {scene} = this.arena;
    const color = equip ? 0x62ffda : 0x4edbff;
    const mark = sprite(scene,equip ? "edge" : "mark",color,3.8);
    mark.position.copy(to.pos);
    const objects = [mark], lines = [];
    let path, bead;
    if (from && from.pos.distanceTo(to.pos)>.1) {
      const mid = from.pos.clone().lerp(to.pos,.5);
      mid.y = Math.min(2.2,.55+from.pos.distanceTo(to.pos)*.27);
      path = new T.QuadraticBezierCurve3(from.pos,mid,to.pos);
      for (let i=0; i<(equip ? 2 : 1); i++) {
        const line = strand(path,i,mark.material.uniforms);
        line.material.uniforms.equip.value = Number(equip);
        lines.push(line);
        objects.push(line);
        scene.add(line);
      }
      bead = new T.Mesh(new T.OctahedronGeometry(.092),new T.MeshBasicMaterial({color:0xffffff}));
      scene.add(bead);
      objects.push(bead);
    }
    let locked = false;
    this.play(ms,elapsed => {
      const u = elapsed/ms, progress = smooth((u-.06)/.36);
      const shader = mark.material.uniforms;
      shader.time.value = u*2.1;
      shader.intensity.value = smooth(u/.12)*(1-smooth((u-.76)/.24));
      if (path) {
        for (const line of lines) line.material.uniforms.limit.value = progress;
        bead.visible = progress>0 && progress<1;
        path.getPointAt(progress,bead.position);
      }
      mark.visible = equip ? u>=.42 : u>.14;
      if (equip) {
        mark.rotation.order = "YXZ";
        mark.rotation.y = to.entry?.targetRotY || 0;
        mark.scale.set(2.16/3.8,2.64/3.8,1);
        if (u>=.42 && to.entry && this.arena.cardMeshes.get(to.key)===to.entry && !to.entry.lift) {
          const y = .18*Math.sin(Math.PI*smooth((u-.42)/.28));
          to.entry.mesh.position.y = to.entry.targetPos.y+y;
          mark.position.y = to.entry.mesh.position.y+.035;
        }
      } else {
        mark.rotation.order="YXZ";
        mark.rotation.y=to.entry?.targetRotY || 0;
        mark.scale.setScalar(1.52-.40*smooth((u-.14)/.28));
      }
      if (!locked && u>=.42) {
        locked = true;
        this.burst(to.pos,color,ms/1000,false,equip ? .53 : .32);
      }
    },objects);
  }

  negate(ev,ms) {
    const {scene,camera} = this.arena;
    const source = this.point(ev.source);
    const art = ev.card?.artId ?? ev.card?.id;
    // Never mark a replacement occupying the original slot.
    const field = source?.entry && art && (source.entry.wasFaceDown || source.entry.artId!==art)
      ? null : source;
    if (!field && ev.owner==null) return;
    const color = 0xff485e;
    const pos = field?.pos ?? new T.Vector3(0,.2,ev.owner===1 ? -.9 : .9);
    const stop = sprite(scene,"stop",color,2.65);
    const sparks = new T.InstancedMesh(new T.OctahedronGeometry(1),
      new T.MeshBasicMaterial({color,transparent:true,depthWrite:false,blending:T.AdditiveBlending}),96);
    sparks.frustumCulled = false;
    scene.add(sparks);
    const fragment = new T.Object3D();
    const objects = [stop,sparks];
    let proxy;
    if (!field?.entry && art) {
      proxy = this.arena._makeCardMesh(art);
      proxy.position.copy(pos);
      proxy.rotation.y = ev.owner===1 ? Math.PI : 0;
      scene.add(proxy);
      objects.push(proxy);
    }
    const shade = new T.Mesh(new T.PlaneGeometry(1.4,1.92),
      new T.MeshBasicMaterial({color:0x040814,transparent:true,depthWrite:false}));
    shade.position.copy(pos);
    shade.position.y+=.045;
    shade.rotation.set(-Math.PI/2,field?.entry?.targetRotY || 0,0,"YXZ");
    scene.add(shade);
    objects.push(shade);
    let fired=false;
    this.play(ms,elapsed=>{
      const u = elapsed/ms, age = u-.51;
      if (proxy) proxy.scale.setScalar(1-smooth((u-.8)/.2));
      shade.material.opacity = .63*smooth(u/.19)*(1-smooth((u-.68)/.32));
      stop.position.copy(pos);
      stop.position.y+=.32;
      stop.quaternion.copy(camera.quaternion);
      stop.material.depthTest = false;
      stop.material.uniforms.time.value = u*1.85;
      stop.material.uniforms.intensity.value = smooth(u/.12);
      stop.visible = age<.04;
      stop.scale.setScalar((1.45-.45*smooth(u/.2))*(1-smooth(age/.04)));
      sparks.visible = age>=0 && age<.4;
      if (age>=0 && !fired) {
        fired=true;
        this.burst(pos,color,ms/1000,false,.55);
      }
      if (sparks.visible) {
        sparks.position.copy(stop.position);
        sparks.quaternion.copy(camera.quaternion);
        sparks.scale.setScalar(.76);
        scatter(sparks,fragment,age/.4);
      }
    },objects);
  }

  // High-level normal summons already have their own entrance and drop.
  // Borrow only the elemental layer and align it to the existing landing.
  summonAttribute(key, card) {
    const {scene,cardMeshes} = this.arena;
    const entry = cardMeshes.get(key);
    if (!entry?.drop) return;
    const aura = attributeEffect(scene,card?.attribute,entry.targetPos);
    if (!aura) return;
    const {start,duration} = entry.drop;
    const length = Math.min(620,duration/.48);
    const delay = start+duration-.48*length-performance.now();
    this.play(length, ms => {
      if (cardMeshes.get(key)!==entry) return false;
      aura.update(ms/length);
    },aura.objects,delay);
  }

  specialSummon(key,kind,beatMs,startedAt) {
    const {scene,cardMeshes}=this.arena;
    const entry=cardMeshes.get(key);
    if(!entry) return false;
    const gate=summonGate(scene,kind,entry.targetPos) ?? summonGate(scene,"SPECIAL",entry.targetPos);
    const drop=entry.drop;
    const impact=drop ? drop.start-startedAt+drop.duration : beatMs*.62;
    const lead=Math.min(520,impact*.6);
    const delay=startedAt-performance.now();
    if(!drop) entry.spawnDelay=0;
    this.play(beatMs,ms=>{
      if(cardMeshes.get(key)!==entry) return false;
      // Flare when the card physically lands, including scheduled boss drops.
      const t=!drop ? ms/beatMs : ms<lead ? .31*ms/lead :
        ms<impact ? .31+.31*(ms-lead)/(impact-lead) :
        .62+.38*(ms-impact)/Math.max(1,beatMs-impact);
      gate.update(t);
      if(!drop){
        const f=smooth((t-.16)/.46);
        const m=entry.mesh;
        m.visible=t>=.16;
        m.position.copy(entry.targetPos);
        m.position.y+=2.45*(1-f);
        m.rotation.set(0,entry.targetRotY+.52*(1-f),entry.targetRotZ);
        m.scale.setScalar(entry.baseScale*(.46+.54*f));
      }
    },gate.objects,delay);
    return true;
  }

  summon(key, card, beatMs) {
    const {cardMeshes,scene} = this.arena;
    const entry = cardMeshes.get(key);
    if(!entry) return;
    const {mesh,targetPos:pos,targetRotY:yaw} = entry;
    const color = tint(card,0x72dfff);
    const seal = sprite(scene,"seal",color,4.65);
    const aura = attributeEffect(scene,card?.attribute,pos);
    const pillar = aura ? null : sprite(scene,"pillar",color,4);
    const flash = aura ? sprite(scene,"flare",color,4) : null;
    if (flash) flash.position.set(pos.x,.62,pos.z-1.05);
    seal.position.set(pos.x,.055,pos.z);
    if (pillar) {
      pillar.position.set(pos.x,2,pos.z-.86);
      pillar.rotation.x = 0;
    }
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
      if (aura) {
        flash.quaternion.copy(this.arena.camera.quaternion);
        flash.material.uniforms.flash.value = u<.48 ? 0 : Math.exp(-12*(u-.48))*(1-u)*1.9;
        return aura.update(u);
      }
      pillar.material.uniforms.flash.value = Math.sin(Math.PI*u)*.85;
      pillar.material.uniforms.time.value = u*1.6;
      if(drop===1 && !landed) {
        landed = true;
        this.burst(pos,color,beatMs/520,true);
      }
    },aura ? [seal,flash,...aura.objects] : [seal,pillar]);
  }

  shatter(mesh, pos, yaw, colorCard, delay, speed, sound, preBreakSound = null) {
    const {width,depth} = mesh.geometry.parameters;
    const shards = fracture(mesh.userData.frontMat.map,width,depth);
    shards.position.set(pos.x,.09,pos.z);
    shards.rotation.y = yaw;
    shards.visible = false;
    this.arena.scene.add(shards);
    let broken = false;
    let cracked = false;
    this.play(790*speed, ms => {
      const u = ms/(790*speed);
      if(u<.26) {
        if(!cracked && ms > 0) {
          cracked = true;
          preBreakSound?.();
        }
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
    const dest = direct ? new T.Vector3(0,defSide===0 ? 2.05 : 1.15,defSide===1?-5.85:5.85)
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
    const lethal = Boolean(opts.lethal);
    const windup = lethal ? .34 : .18;
    const impact = lethal ? .43 : .27;
    const duration = lethal ? 1350 : 580;
    this.arena.director?.attack(start, dest, speed * (impact / .27));
    const strength = .7+Math.min(5000,Math.max(0,Number(opts.atk)||0))/6000;
    const trail = sprite(scene,"trail",color,1);
    trail.rotation.order = "YXZ";
    trail.rotation.y = Math.atan2(-dir.x,-dir.z);
    const origin = a.mesh.position.clone();
    let struck = false;
    let dashed = false;
    this.play(duration*speed, ms => {
      // Pin the first contact frame if rendering skipped over the hit.
      const clock = ms/(1000*speed);
      if (!dashed && ms >= 0) {
        dashed = true;
        opts.onDash?.(impact * 1000 * speed);
      }
      const t = !struck && clock>=impact && clock<(lethal ? 1.35 : .52) ? impact : clock;
      const age = t-impact;
      const wind = smooth(t/windup);
      const dash = clamp((t-windup)/(impact-windup));
      const drive = lethal ? dash*dash : dash*(.15+.85*dash);
      const back = lethal ? clamp((t-.49)/.86) : clamp((age-.026)/.245);
      const recoil = 1-(1-back)**(lethal ? 2 : 3);
      const lift = wind*(1-drive)+Math.sin(Math.PI*back);
      const pull = lethal ? 1.28*wind*(1-drive)
        : .56*strength*wind*(1-drive)+.1*Math.sin(Math.PI*clamp((age-.13)/.18))**2;
      const m = a.mesh;
      if(cardMeshes.get(attKey)===a) {
        m.position.lerpVectors(origin,start,wind).lerp(end,drive*(1-recoil)).addScaledVector(dir,-pull);
        m.position.y += lethal ? 1.52*wind*(1-drive) + 1.85*4*back*(1-back) : .63*lift;
        m.rotation.set(.28*lift,a.targetRotY-.14*lift,a.targetRotZ+.12*lift);
        const rush = direct ? drive*(1-recoil) : 0;
        m.scale.setScalar(a.baseScale*(1+ rush*(defSide===0 ? .68 : .22)));
        if (direct) m.rotation.x += rush * (defSide===0 ? .55 : -.32);
        m.userData.frontMat.emissiveIntensity = 0;
      }
      const length = 2.15*drive*(1-smooth(age/.055));
      trail.visible = length>.01 && cardMeshes.get(attKey)===a;
      trail.scale.set(1.62,length,1);
      trail.position.copy(m.position).addScaledVector(dir,-.9-length/2);
      trail.position.y += .035;
      if(!struck && age>=0) {
        struck = true;
        this.burst(hit,lethal ? 0xff5338 : color,speed,false,lethal ? 2 : strength);
        this.arena.shake(lethal ? .78 : .085*strength);
        opts.onHit?.(duration * speed - ms);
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
