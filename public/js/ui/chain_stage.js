import * as T from "../vendor/three.module.min.js";

const clamp=x=>Math.max(0,Math.min(1,x));
const ease=x=>{x=clamp(x);return x*x*(3-2*x)};
const cyan=0x49daff, gold=0xffba57, red=0xff465c;
export function chainStep(n,u){
  const duration=1210+480*n;
  const build=Math.min(920,420+(n-1)*190);
  const ms=clamp(u)*duration;
  const resolve=(ms-build-220)/480;
  const building=resolve<0;
  const progress=ms*(n-1)/build;
  const index=building ? Math.min(n-1,Math.floor(progress+.22)) : Math.max(0,n-1-Math.floor(resolve));
  return {index,building,progress,resolve,ms,duration};
}

// Orthographic foreground pass using the arena's existing WebGL context.
// The cards share the arena texture cache. Only the text maps belong to this pass.
export function chainStage(links,texture,onStep){
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-6,6,4,-4,.1,50);
  camera.position.z=12;
  const n=links.length, visible=Math.min(4,n),spacing=visible===2?4.5:visible===3?3.65:2.94;
  const generated=[];
  const font=document.documentElement && getComputedStyle(document.documentElement).getPropertyValue("--font-phase").trim()
    || '"Chakra Petch", "WCT Chakra Petch", "Segoe UI", sans-serif';
  function lettering(ctx,text,size,x,y,width){
    ctx.save();
    ctx.translate(x,y);
    ctx.transform(1,0,Math.tan(-8*Math.PI/180),1,0,0);
    ctx.font="italic 700 "+size+"px "+font;
    ctx.letterSpacing=(-.02*size)+"px";
    ctx.fillText(text,0,0,width);
    ctx.restore();
  }
  const plane=(parent,w,h,opts)=>{
    const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({transparent:true,...opts}));
    parent.add(m);
    return m;
  };
  const shade=plane(scene,40,24,{color:0x040919,depthWrite:false});
  shade.position.z=-5;
  const key=new T.DirectionalLight(0xf2f9ff,3.2);
  key.position.set(-2,4,4);
  const rim=new T.DirectionalLight(0x5198ff,2.3);
  rim.position.set(1,-3,1);
  scene.add(key,rim,new T.AmbientLight(0x98accb,.9));
  function label(parent,w,h,width,height){
    const canvas=document.createElement("canvas");
    canvas.width=width;canvas.height=height;
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    generated.push(map);
    const mesh=plane(parent,w,h,{map,depthWrite:false});
    const ctx=canvas.getContext("2d");
    ctx.textAlign="center";ctx.textBaseline="middle";
    return {mesh,ctx,map};
  }
  const caption=label(scene,10.8,1.02,1536,144);
  caption.mesh.position.set(0,2.58,2);
  const nodes=links.map((link,i)=>{
    const group=new T.Group();
    scene.add(group);
    const ink=link.owner===1?gold:cyan;
    const frame=plane(group,1.69,2.405,{color:ink});
    const face=plane(group,1.63,2.35,{map:texture(link.card)});
    face.position.z=.025;
    const number=label(group,.83,.83,160,160);
    number.mesh.position.set(0,-1.27,.09);
    const c=number.ctx;
    c.fillStyle="#09111e";c.strokeStyle=link.owner===1?"#ffba57":"#49daff";
    c.lineWidth=7;c.beginPath();c.arc(80,80,69,0,Math.PI*2);c.fill();c.stroke();
    c.fillStyle="white";lettering(c,String(link.chainSize??i+1),86,78,84,110);
    const slash=plane(group,2.66,.085,{color:red});
    slash.rotation.z=.94;
    slash.position.z=.06;
    return {group,ink,frame,face,number,slash};
  });
  const rings=new T.InstancedMesh(new T.TorusGeometry(.116,.032,8,20),
    new T.MeshPhongMaterial({color:0xd2edff,specular:0xffffff,shininess:32,transparent:true}),96);
  rings.frustumCulled=false;
  scene.add(rings);
  const helper=new T.Object3D(),silver=new T.Color(0xbad4ee),hot=new T.Color(0xffcc72);
  let last="";
  function update(u){
    const {index,building,progress,resolve,ms,duration}=chainStep(n,u);
    const negated=!building&&links[index].negated;
    const state=[index,building,!!negated].join("/");
    if(last!==state){
      const c=caption.ctx;
      c.clearRect(0,0,1536,144);
      c.fillStyle=negated?"#ff6573":building?"#72e1ff":"#ffcd7b";
      lettering(c,(building?"CHAIN":negated?"NEGATED":"RESOLVING")+"   "+(links[index].chainSize??index+1)+" / "+n,42,768,30,1450);
      c.fillStyle="#ffffff";
      lettering(c,links[index].card?.name||"Chain Link",64,768,101,1470);
      caption.map.needsUpdate=true;
      if(last.split("/").slice(0,2).join("/")!==state.split("/").slice(0,2).join("/"))onStep?.(index,building);
      last=state;
    }
    const fade=ease(ms/110)*ease((duration-ms)/180);
    shade.material.opacity=.89*fade;
    caption.mesh.material.opacity=fade;
    const cursor=building?Math.min(n-1,progress):Math.max(0,n-1-resolve);
    const offset=Math.min(n-visible,Math.max(0,cursor-(visible-1)/2));
    for(let i=0;i<n;i++){
      const {group,ink,frame,face,number,slash}=nodes[i];
      const x=i-offset-(visible-1)/2;
      const appear=i===0?ease(ms/160):ease((progress-i+.54)/.54);
      const resolved=resolve-(n-1-i);
      const active=i===index&&!building;
      const snap=active?Math.sin(Math.PI*clamp(resolved)):0;
      const broken=resolved>=0&&links[i].negated;
      const opacity=fade*appear*(1-ease(Math.abs(x)-(visible-1)/2));
      group.visible=opacity>.001;
      group.position.set(x*spacing,(i%2 ? .24:-.24)-.12,active ? .7:0);
      group.scale.setScalar((.76+.24*appear)*(1+.19*snap-.15*ease(resolved-.7)));
      group.rotation.set(.05,-.065*x+.96*(1-appear),broken ? .06*Math.sin(25*resolved)*snap:0);
      frame.material.color.setHex(broken?red:active?0xffffff:ink);
      frame.material.opacity=opacity;
      face.material.opacity=number.mesh.material.opacity=opacity;
      face.material.color.setScalar(broken ? .22 : resolved>1 ? .36:1+.38*snap);
      slash.visible=!!broken;
      slash.material.opacity=opacity;
      slash.scale.x=ease(resolved*4);
    }
    rings.count=0;
    rings.material.opacity=fade;
    for(let i=1;i<n;i++){
      const a=nodes[i-1].group,b=nodes[i].group;
      if(!a.visible||!b.visible)continue;
      const distance=spacing-1.38;
      const pieces=Math.ceil(distance/.19);
      const travel=clamp((progress-i+1)*1.55);
      const retract=ease((resolve-(n-1-i)-.38)/.62);
      for(let j=0;j<pieces;j++){
        const f=(j+.5)/pieces;
        if(f>Math.min(travel,1-retract))break;
        const sag=.28*Math.sin(Math.PI*f)*(1-retract);
        helper.position.set(a.position.x+.69+distance*f,T.MathUtils.lerp(a.position.y,b.position.y,f)-sag,-.22);
        helper.rotation.set((j%2?1.08:-.28)+.14*Math.sin(ms*.009+j),0,
          Math.atan2(b.position.y-a.position.y-.88*Math.cos(Math.PI*f)*(1-retract),distance),"ZYX");
        helper.scale.set(1.55,1,1);
        helper.updateMatrix();
        rings.setMatrixAt(rings.count,helper.matrix);
        rings.setColorAt(rings.count++,Math.abs(f-(building?travel:1-retract))<.18?hot:silver);
      }
    }
    rings.instanceMatrix.needsUpdate=true;
    if(rings.instanceColor)rings.instanceColor.needsUpdate=true;
  }
  function render(renderer,aspect){
    const h=Math.max(3.55,6.05/aspect);
    camera.left=-h*aspect;camera.right=h*aspect;camera.top=h;camera.bottom=-h;
    camera.updateProjectionMatrix();
    const clear=renderer.autoClear;
    try{
      renderer.autoClear=false;
      renderer.clearDepth();
      renderer.render(scene,camera);
    }finally{renderer.autoClear=clear}
  }
  function dispose(){
    scene.traverse(m=>{m.geometry?.dispose();m.material?.dispose();if(m.isInstancedMesh)m.dispose()});
    for(const tex of generated)tex.dispose();
  }
  return {update,render,dispose};
}
