import * as T from "../vendor/three.module.min.js";

export const activationShaders = {
  edge: `uniform float intensity,shine;
  void main(){
    vec2 p=(v-.5)*vec2(2.5,3.24);
    vec2 d=abs(p)-vec2(.81,1.18);
    float r=abs(max(d.x,d.y));
    float head=pow(.5+.5*cos(2.*atan(p.y,p.x)-time*10.),6.);
    float border=(exp(-r*74.)+.33*exp(-r*10.))*(.6+2.*head);
    float gloss=exp(-abs(p.y+.35*p.x+1.6-3.2*fract(time*1.3))*13.)*step(max(d.x,d.y),0.);
    float art=exp(-3.8*length(p-vec2(0.,.21)));
    gl_FragColor=vec4(ink+.19,intensity*(border+.36*gloss+shine*art));
  }`,
  mark: `uniform float intensity;
  void main(){
    vec2 p=(v-.5)*4.6;
    float r=length(p),a=atan(p.y,p.x);
    float ticks=step(.78,fract(a*12.7324+time*.7))*step(abs(r-1.36),.065);
    float arcs=step(.14,fract(a*1.27324-time*.35))*exp(-abs(r-1.48)*65.);
    float crosshair=exp(-min(abs(p.x),abs(p.y))*42.)*smoothstep(.45,.75,r)*(1.-smoothstep(1.55,1.7,r));
    float pointers=step(abs(r-1.13)+1.7*min(abs(p.x),abs(p.y)),.15);
    // Corner sights close on the card as the travelling pulse arrives.
    float lock=smoothstep(.30,.88,time);
    vec2 box=abs(p)-vec2(.91,1.26)*(1.22-.22*lock);
    float corners=exp(-min(abs(box.x),abs(box.y))*47.)*step(-.31,min(box.x,box.y))*step(max(box.x,box.y),.03);
    float glint=exp(-abs(time-.88)*8.);
    gl_FragColor=vec4(ink+.15+glint*.31,intensity*(corners*1.6+ticks*.5+arcs*.66+crosshair*.65+pointers+exp(-abs(r-1.24)*95.)));
  }`,
  stop: `uniform float intensity;
  void main(){
    vec2 p=(v-.5)*3.5;
    float r=length(p);
    float d=min(abs(r-1.03),max(abs(p.x-p.y)*.707,r-1.03));
    float band=1.-smoothstep(.055,.077,d);
    float halo=exp(-abs(r-1.21)*48.)*step(.31,fract(atan(p.y,p.x)*1.27324-time*.85));
    float cut=exp(-abs(p.x-p.y)*19.)*smoothstep(.16,.65,time);
    gl_FragColor=vec4(ink+vec3(.1,.04,.04)+.28*cut,intensity*(band+.56*exp(-d*10.)+.76*halo+cut));
  }`,
};

export function strand(curve,i,uniforms){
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
    return new T.Mesh(geo,mat);
}

export function scatter(sparks,fragment,u){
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
