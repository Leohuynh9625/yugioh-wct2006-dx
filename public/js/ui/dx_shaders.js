// Shared by the DX preview and the live arena.
export const fragments = {
  wave: `void main(){
  float r=length(v-.5)*2.;
  gl_FragColor=vec4(ink+.23,(1.-smoothstep(.13,.27,time-focusTime))*flash*(exp(-abs(r-.82)*70.)+.24*exp(-abs(r-.78)*14.)));
}`,
  seal: `void main(){
  vec2 p=(v-.5)*7.;float r=length(p),a=atan(p.y,p.x);
  float m=0.;
  for(int i=0;i<4;i++){
    float k=float(i),rad=1.54+k*.235;
    float angle=a+time*(mod(k,2.)-.5)*.65;
    float gap=step(.12,fract(angle*1.90986+k*.22));
    m+=gap*(.8*exp(-abs(r-rad)*95.)+.15*exp(-abs(r-rad)*14.));
    m+=step(.76,fract(angle*15.27887))*step(abs(r-rad+.055),.036)*.36;
  }
  float spokes=abs(cos(a*6.+time*.7));
  m+=smoothstep(.986,1.,spokes)*exp(-abs(r-2.35)*10.);
  gl_FragColor=vec4(ink+.13,m*(.58+flash*.58));
}`,
  flare: `void main(){
  vec2 p=abs(v-.5)*2.;
  float a=exp(-length(p)*4.)+exp(-p.y*90.-p.x*4.)+exp(-p.x*120.-p.y*9.);
  gl_FragColor=vec4(ink+.24,flash*a*.78*(1.-smoothstep(.54,1.,length(p))));
}`,
  pillar: `void main(){
  float x=abs(v.x-.5)*2.;
  float ray=pow(max(0.,sin(67.*x+time*2.)*cos(33.*x-time)),6.);
  gl_FragColor=vec4(ink+.08,flash*(.15+ray*.72)*pow(1.-x,1.4)*pow(1.-v.y,2.));
}`,
  trail: `void main(){
  float x=abs(v.x-.5)*2.;
  float edge=exp(-abs(x-.77)*55.);
  float streak=pow(.5+.5*cos(x*91.),8.);
  gl_FragColor=vec4(ink+.24,(edge+.12+.36*streak)*v.y*v.y*(1.-smoothstep(.79,1.,x)));
}`
};
