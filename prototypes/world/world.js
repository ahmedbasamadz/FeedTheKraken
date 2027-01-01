/* عالم "أطعم الكراكن" ثلاثي الأبعاد. كل شي هنا مجسم حقيقي مبني بالكود على Three.js r128.
   الترتيب: أدوات ← بحر وسماء ← سفينة ← جزيرة ← كراكن ← تحت الماء */
// مقاس السفينة الجديدة بوحدات العالم. half وbeam: نصف طول ونصف عرض البدن عند خط الماء
const SHIP = { s: 1.35, x: 0, y: 0, mid: -.6, half: 10.5, beam: 3.35, bow: 10.3, flag: [-1.25, 22.2, 0], shadow: 2048 };
const BED = -44, BONES = { x: -1, z: 6 }; // عمق القاع، ومكان كومة العظام (فاضي الحين)
// لون الماء حسب العمق: أزرق ثم كحلي ثم بنفسجي داكن #1a1128 (بقيم الشاشة مباشرة)
const WATER = `vec3 W(float d){vec3 r=mix(vec3(.10,.53,.73),vec3(.045,.31,.55),smoothstep(0.,12.,d));r=mix(r,vec3(.085,.16,.37),smoothstep(9.,24.,d));return mix(r,vec3(.102,.067,.157),smoothstep(20.,38.,d));}`;
function makeWorld(T, normals, model, tex) {
  Object.assign(T.ShaderChunk, { // ضباب واحد لكل المجسمات: فوق الماء سماوي، وتحته يتبع العمق واتجاه النظر
    fog_pars_vertex: '#ifdef USE_FOG\nvarying vec3 vFP;\n#endif', fog_vertex: '#ifdef USE_FOG\nvFP=mvPosition.xyz;\n#endif',
    fog_pars_fragment: '#ifdef USE_FOG\nuniform vec3 fogColor;uniform float fogDensity;varying vec3 vFP;' + WATER + '\n#endif',
    fog_fragment: '#ifdef USE_FOG\n{float fd=length(vFP);if(fogDensity>.01){float uy=dot(vFP/fd,viewMatrix[1].xyz);gl_FragColor.rgb=mix(gl_FragColor.rgb,W(max(-cameraPosition.y-uy*16.,0.)),1.-exp(-pow(fd*fogDensity,1.5)));}else gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-fogDensity*fogDensity*fd*fd));}\n#endif' });
  const V = (x, y, z) => new T.Vector3(x, y, z), lerp = (a, b, k) => a + (b - a) * k;
  const cl = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b), ss = (a, b, v) => { v = cl((v - a) / (b - a)); return v * v * (3 - 2 * v) };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const scene = new T.Scene(), U = { t: { value: 0 }, nm: { value: normals }, wt: { value: tex.water }, cl: { value: tex.clouds }, sink: { value: 0 }, burst: { value: 0 }, sun: { value: V(-.42, .74, -.52).normalize() } };
  const upd = [];

  /* ---------- خامات مرسومة ---------- */
  function canvas(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return t }
  const grain = canvas(512, 512, (g, w, h) => { const d = g.createImageData(w, h); seed = 3; const n = []; for (let i = 0; i < 4; i++) { const s = 8 << i; n.push([s, Array.from({ length: s * s }, rnd)]) }
    const at = (s, a, x, y) => { const X = x * s / w, Y = y * s / h, i = X | 0, j = Y | 0, f = ss(0, 1, X - i), k = ss(0, 1, Y - j), q = (p, r) => a[(p % s) + (r % s) * s]; return lerp(lerp(q(i, j), q(i + 1, j), f), lerp(q(i, j + 1), q(i + 1, j + 1), f), k) };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; n.forEach(([s, a], i) => v += at(s, a, x, y) * [.4, .28, .2, .12][i]); v = v * 180 + 60 + rnd() * 26; const o = (y * w + x) * 4; d.data[o] = d.data[o + 1] = d.data[o + 2] = v; d.data[o + 3] = 255 } g.putImageData(d, 0, 0) });

  /* ---------- الأمواج: نفس المعادلة للبحر ولحركة السفينة ---------- */
  const W = [[1, .25, .42, 36], [.7, -.72, .27, 22], [.2, .98, .17, 13.5], [-.5, .86, .1, 8.4], [.88, .47, .065, 5.2]].map(([x, z, A, l]) => { const n = Math.hypot(x, z), k = 2 * Math.PI / l; return { x: x / n, z: z / n, A, k, w: Math.sqrt(9.8 * k) * .8 } });
  const waveY = (x, z, t) => W.reduce((s, w) => s + w.A * Math.sin(w.k * (w.x * x + w.z * z) - w.w * t), 0);
  const ISLE = { x: -106, z: 70, r: 46 };
  const SKY = `vec3 sky(vec3 d){float y=max(d.y,0.);vec3 c=mix(vec3(.13,.42,.86),vec3(.004,.115,.56),pow(y,.42));c=mix(c,vec3(.001,.04,.32),smoothstep(.2,.9,y));return c;}
`;
  { // شبكة دائرية: كثيفة حول السفينة وتخف للأفق
    const R = 140, S = 190, p = [], ix = []; for (let i = 0; i <= R; i++) { const r = Math.pow(i / R, 3.1) * 900 + i * .22; for (let j = 0; j <= S; j++) { const a = j / S * Math.PI * 2; p.push(Math.cos(a) * r, 0, Math.sin(a) * r) } }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; ix.push(a, a + 1, b, b, a + 1, b + 1) }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    const gl = W.map(w => `{float f=${w.k.toFixed(5)}*dot(vec2(${w.x.toFixed(4)},${w.z.toFixed(4)}),p.xz)-${w.w.toFixed(4)}*t,s=sin(f),c=cos(f);d+=vec3(${(w.x * w.A * .75).toFixed(4)}*c,${w.A.toFixed(4)}*s,${(w.z * w.A * .75).toFixed(4)}*c);n-=vec3(${(w.x * w.k * w.A).toFixed(5)}*c,${(w.k * w.A * .75).toFixed(5)}*s,${(w.z * w.k * w.A).toFixed(5)}*c);}`).join('\n');
    const m = new T.ShaderMaterial({ side: T.DoubleSide, lights: true, uniforms: Object.assign(T.UniformsUtils.clone(T.UniformsLib.lights), { t: U.t, nm: U.nm, wt: U.wt, sun: U.sun }),
      vertexShader: `uniform float t;varying vec3 P,N;varying float H;
#include <common>
#include <shadowmap_pars_vertex>
void main(){vec3 p=position,d=vec3(0.),n=vec3(0.,1.,0.);${gl}
        float k=1.-smoothstep(60.,330.,length(p.xz));d*=k;n=mix(vec3(0.,1.,0.),n,k);P=p+d;N=n;H=d.y;vec4 worldPosition=vec4(P,1.);vec3 transformedNormal=mat3(viewMatrix)*normalize(n);
#include <shadowmap_vertex>
gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}`,
      fragmentShader: `uniform float t;uniform sampler2D nm,wt;uniform vec3 sun;varying vec3 P,N;varying float H;
#include <common>
#include <packing>
uniform bool receiveShadow;
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${SKY}${WATER}
       void main(){vec3 e=cameraPosition-P;float D=length(e);vec3 v=e/D;
        vec2 q=P.xz;vec3 a=texture2D(nm,q*.021+vec2(t*.011,t*.007)).xzy*2.-1.,b=texture2D(nm,q*.067-vec2(t*.02,-t*.013)).xzy*2.-1.,c=texture2D(nm,q.yx*.19+vec2(t*.05,t*.03)).xzy*2.-1.;
        float far=exp(-D*.006);vec3 n=normalize(N+vec3(a.x+b.x*.8+c.x*.42*far,0.,a.z+b.z*.8+c.z*.42*far)*(.2*far+.05));
        float is=length(q-vec2(${ISLE.x}.,${ISLE.z}.));
        if(!gl_FrontFacing){ // السطح من تحت: نافذة ضوء فوقنا، والباقي يذوب في لون الماء
          vec3 r=-v;float k=r.y+(n.x*r.x+n.z*r.z)*.9+(a.x+b.z)*.05;float s=smoothstep(.42,.86,k);
          vec2 w=q*.045+n.xz*.35;float ca=min(texture2D(wt,w+vec2(t*.012,0.)).b,texture2D(wt,w*1.27-vec2(0.,t*.014)).b);
          vec3 u=mix(vec3(.05,.34,.52),vec3(.42,.84,.90),s)+ca*mix(.10,.42,s)*vec3(.8,1.,1.);u+=pow(max(dot(normalize(r+vec3(n.x,0.,n.z)*.5),normalize(vec3(-.18,.9,.34))),0.),26.)*vec3(.75,.72,.6);
          float cd=max(-cameraPosition.y,0.);gl_FragColor=vec4(mix(W(max(cd-r.y*16.,0.)),u,exp(-pow(D*.021,1.5))),1.);return;
        }else{
        float f=.02+.98*pow(1.-max(dot(n,v),0.),5.);f=min(f,.72);float shd=getShadowMask();vec2 s=(q-vec2(${SHIP.mid.toFixed(2)},0.))/vec2(${(SHIP.half/14).toFixed(4)},${(SHIP.beam/4).toFixed(4)});
        vec3 r=reflect(-v,n);r.y=abs(r.y);
        float sh=1.-smoothstep(${ISLE.r}.-2.,${ISLE.r}.+34.,is);
        vec3 body=mix(vec3(.002,.085,.19),vec3(.0,.19,.27),smoothstep(-.7,.9,H)*.75+max(dot(n.xz,v.xz),0.)*.7);
        body=mix(body,vec3(.02,.55,.52),sh*.85);body+=vec3(.0,.20,.17)*pow(max(H+.35,0.),2.)*.55;
        vec2 o=s/vec2(14.7,4.35);float hd=length(o);float no=texture2D(wt,q*.031+vec2(t*.016,t*.006)).g*.6+texture2D(wt,q.yx*.094-vec2(t*.02,-t*.011)).g*.4;
        float la=texture2D(wt,q*.105+n.xz*.10+vec2(t*.011,0.)).r*.58+texture2D(wt,q.yx*.247-vec2(t*.024,t*.008)).r*.42;la=mix(la,.5,smoothstep(60.,260.,D));
        body*=mix(.42,1.,smoothstep(.95,1.9,hd))*mix(.2,1.,shd);
        vec3 col=mix(body,sky(r)*mix(.48,1.,shd),f);
        float sp=max(dot(r,sun),0.);col+=vec3(1.,.95,.82)*(pow(sp,900.)*26.+pow(sp,90.)*.5)*shd;
        float foam=smoothstep(.50,1.05,H*.66+no*.62)*.78;                                    // قمم الموج
        foam+=smoothstep(1.42,.98,hd)*(.45+no*.9);      // حول البدن
        float bow=smoothstep(9.,15.,s.x)*smoothstep(5.2,1.4,abs(abs(s.y)-(17.5-s.x)*.55))*step(s.x,18.);foam+=bow*(.3+no*.8);
        float wk=-s.x-13.;foam+=smoothstep(0.,4.,wk)*exp(-wk*.035)*smoothstep(3.6+wk*.13,1.2,abs(s.y))*(.25+no*.75);
        float sb=is-${ISLE.r}.+3.+sin(atan(q.y-${ISLE.z}.,q.x-(${ISLE.x}.))*9.)*1.6;foam+=smoothstep(2.6,0.,abs(sb-1.8-sin(t*.7)*1.2))*(.35+no*.7);
        foam=clamp(foam,0.,1.);foam=smoothstep(1.02-foam,1.42-foam,la)*smoothstep(0.,.18,foam); // الرغوة تتفكك لخيوط ناعمة بدل مربعات
        col=mix(col,vec3(.86,.95,.97)*(.82+.25*no)*mix(.55,1.,shd),foam*.94);
        col=mix(col,vec3(.12,.40,.82),1.-exp(-pow(D*.0031,1.6)));gl_FragColor=vec4(col,1.);}
        #include <tonemapping_fragment>
        #include <encodings_fragment>
       }` });
    const s = new T.Mesh(g, m); s.frustumCulled = false; s.receiveShadow = true; scene.add(s) }
  const skyMat = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: { t: U.t, sun: U.sun, cl: U.cl, wt: U.wt }, vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
    fragmentShader: `varying vec3 d;uniform float t;uniform vec3 sun;uniform sampler2D cl,wt;${SKY}
     vec4 cub(vec2 u){vec2 s=vec2(4096.,400.),p=u*s-.5,f=fract(p);p-=f;vec2 q=1.-f,w0=q*q*q/6.,w3=f*f*f/6.,w1=(4.-6.*f*f+3.*f*f*f)/6.,g0=w0+w1,g1=1.-g0,a=(p-.5+w1/g0)/s,b=(p+1.5+w3/g1)/s;return (texture2D(cl,a)*g0.x+texture2D(cl,vec2(b.x,a.y))*g1.x)*g0.y+(texture2D(cl,vec2(a.x,b.y))*g0.x+texture2D(cl,b)*g1.x)*g1.y;}
     void main(){vec3 n=normalize(d),c=sky(n);float e=asin(clamp(n.y,-1.,1.))*57.29578;
      if(e>.3&&e<33.8){float az=atan(n.x,n.z)/6.2831853;vec2 u=vec2(az+.5+t*.00006,e/34.);vec4 k=cub(u);float b=texture2D(wt,vec2(az*36.,e*.1)).g*.6+texture2D(wt,vec2(az*122.,e*.34)).g*.4;
       float m=smoothstep(.47,.585,k.a+(b-.5)*.17);c=mix(c,mix(vec3(.50,.64,.84),vec3(1.06,1.05,1.01),smoothstep(.25,.92,k.r+(b-.5)*.12)),m*.97);}
      c+=vec3(1.,.9,.7)*pow(max(dot(n,sun),0.),300.)*3.;gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <encodings_fragment>
     }` });
  const dome = new T.Mesh(new T.SphereGeometry(5, 48, 32), skyMat); dome.frustumCulled = false; dome.renderOrder = -5; scene.add(dome);

  /* ---------- السفينة: Dutch Ship Medium من Poly Haven (CC0)، مخففة في models/ship/ship.glb ---------- */
  const ship = new T.Group(); scene.add(ship); const M4 = new T.Matrix4(), Q = new T.Quaternion(), up = V(0, 1, 0);
  const mesh = (g, m, p = ship, sh = true) => { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = sh; p.add(o); return o };
  function grid(nu, nv, f, uv, col) { const p = [], u = [], c = [], ix = []; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const a = i / nu, b = j / nv, q = f(a, b); p.push(q.x, q.y, q.z); u.push(...(uv ? uv(a, b, q) : [a, b])); if (col) c.push(...col(a, b, q)) }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; ix.push(a, b, a + 1, b, b + 1, a + 1) }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2)); if (col) g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals(); return g }
  const hullG = new T.Group(); hullG.scale.setScalar(SHIP.s); hullG.position.set(SHIP.x, SHIP.y, 0); ship.add(hullG);
  { const src = {}; model.updateMatrixWorld(true); model.traverse(o => { if (o.isMesh) src[o.name || o.material.name] = o });
    for (const k of ['hull', 'rig', 'sails']) { const o = src[k], m = o.material, a = o.geometry.attributes.position, p = new Float32Array(a.count * 3), v = V(); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld).toArray(p, i * 3) }
      const g = o.geometry; g.setAttribute('position', new T.BufferAttribute(p, 3)); g.computeBoundingSphere(); for (const t of ['map', 'normalMap', 'roughnessMap']) if (m[t]) m[t].anisotropy = 4;
      m.side = T.DoubleSide; m.shadowSide = T.DoubleSide; if (k === 'hull') { m.normalScale.set(1, 1); m.envMapIntensity = 1 }
      if (k === 'sails') { m.emissive.setHex(0xffe0a8); m.emissiveMap = m.map; m.emissiveIntensity = .24; // الضوء ينفذ من القماش، والشراع يتنفس مع الهوا
        m.onBeforeCompile = s => { s.uniforms.t = U.t; s.vertexShader = 'uniform float t;\n' + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=position;transformed.x+=sin(t*1.5+position.y*.6+position.z*.5)*.07+sin(t*3.7+position.y*1.7-position.z)*.018;') } }
      mesh(g, m, hullG) } }
  const flag = new T.Group(); { // الراية الحمراء: طويلة ومفرودة، موجتها هادية وما تلتف على نفسها
    const LEN = 15.5, g = grid(72, 6, (u, v) => V(u * LEN, (v - .5) * lerp(1.7, .14, Math.pow(u, .95)) - u * u * .7, 0)), m = new T.MeshStandardMaterial({ color: 0xb8160f, roughness: .8, side: T.DoubleSide, emissive: 0x8a0a06, emissiveIntensity: .42 });
    const mv = 'vec3 transformed=position;transformed.z+=sin(uv.x*7.-t*3.6)*.5*uv.x;transformed.y+=sin(uv.x*5.2-t*2.6+.8)*.38*uv.x;';
    m.onBeforeCompile = s => { s.uniforms.t = U.t; s.vertexShader = 'uniform float t;\n' + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normalize(vec3(-cos(uv.x*7.-t*3.6)*.42*(uv.x+.1),0.,1.));').replace('#include <begin_vertex>', mv) };
    const f = mesh(g, m, flag), d = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }); d.onBeforeCompile = s => { s.uniforms.t = U.t; s.vertexShader = 'uniform float t;\n' + s.vertexShader.replace('#include <uv_pars_vertex>', '').replace('#include <uv_vertex>', '').replace('#include <begin_vertex>', mv) }; f.customDepthMaterial = d; f.receiveShadow = false;
    const q = SHIP.flag; flag.position.set(q[0] * SHIP.s + SHIP.x, q[1] * SHIP.s + SHIP.y, q[2] * SHIP.s); ship.add(flag) }
  const FLAG = Math.atan2(.745, -.667); // الهواء يدفعها يمين الشاشة وجهة الذيل
  const aimFlag = th => { const c = Math.atan2(Math.cos(th), Math.sin(th)), k = FLAG - c; flag.rotation.y = FLAG + .46 * Math.sin(2 * k) };
  // رذاذ المقدمة
  const SP = 220, sp = new Float32Array(SP * 3), sg = new T.BufferGeometry(); sg.setAttribute('position', new T.BufferAttribute(sp, 3)); const sr = Array.from({ length: SP }, () => [rnd(), rnd(), rnd(), rnd()]);
  const dot = canvas(64, 64, g => { const q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(.35, 'rgba(255,255,255,.6)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64) });
  const spray = new T.Points(sg, new T.PointsMaterial({ map: dot, size: .6, transparent: true, opacity: .55, depthWrite: false, color: 0xf2fbff })); spray.frustumCulled = false; scene.add(spray);
  upd.push(t => { for (let i = 0; i < SP; i++) { const [a, b, c, d] = sr[i], k = (t * (.55 + a * .3) + b) % 1, s = i % 2 ? 1 : -1, pw = .6 + .5 * Math.sin(t * 1.25); sp[i * 3] = SHIP.bow - k * (3 + c * 4); sp[i * 3 + 1] = .1 + (1.7 + 2.3 * d * pw) * k * (1 - k) * 2.3; sp[i * 3 + 2] = s * (.35 + k * (1.7 + a * 2.1)) } sg.attributes.position.needsUpdate = true });
  // تركب الموج نفسه: أربع نقط حول البدن من معادلة البحر
  const BL = SHIP.half * .72, BW = SHIP.beam * .85;
  upd.push(t => { const c = SHIP.mid, a = waveY(c + BL, 0, t), b = waveY(c - BL, 0, t), e = waveY(c, BW, t), d = waveY(c, -BW, t); ship.position.y = (a + b + e + d) / 4 * .9; ship.rotation.z = Math.atan2(a - b, BL * 2) * .9; ship.rotation.x = Math.atan2(d - e, BW * 2) * .42 + Math.sin(t * .6) * .022 });

  /* ---------- الجزيرة ---------- */
  let isle, trees = 0;
  { const N2 = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = ss(0, 1, x - i), g = ss(0, 1, y - j), h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }; return lerp(lerp(h(i, j), h(i + 1, j), f), lerp(h(i, j + 1), h(i + 1, j + 1), f), g) };
    const fb = (x, y) => N2(x, y) * .5 + N2(x * 2.1, y * 2.1) * .27 + N2(x * 4.3, y * 4.3) * .15 + N2(x * 8.9, y * 8.9) * .08;
    const ht = (x, z) => { const r = Math.hypot(x, z) / ISLE.r + (fb(x * .05 + 9, z * .05) - .5) * .42, b = ss(1.02, .72, r) * 2.6 - ss(.98, 1.25, r) * 5; let p = ss(.66, .16, Math.hypot(x - 5, z * 1.05) / ISLE.r + (fb(x * .07, z * .07 + 4) - .5) * .5) * 30, q = ss(.3, .08, Math.hypot(x + 17, z + 6) / ISLE.r + (fb(x * .09, z * .09) - .5) * .25) * 17; p = Math.max(p, q); const st = 6.5; p = p * .42 + (Math.floor(p / st) + ss(.25, .8, p / st % 1)) * st * .58; return b + p * (.82 + fb(x * .13, z * .13) * .42) };
    const n = 130, sz = ISLE.r * 2.7, g = new T.PlaneGeometry(sz, sz, n, n); g.rotateX(-Math.PI / 2); const P = g.attributes.position, c = []; for (let i = 0; i < P.count; i++) P.setY(i, ht(P.getX(i), P.getZ(i))); g.computeVertexNormals(); const nn = g.attributes.normal;
    const sand = [.93, .80, .55], gr1 = [.10, .30, .05], gr2 = [.24, .46, .09], rk = [.62, .47, .37], rk2 = [.42, .31, .26]; const mx = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), s = nn.getY(i), f = fb(x * .3, z * .3); let k = mx(gr1, gr2, f); k = mx(k, mx(rk2, rk, fb(x * .4, y * .7)), ss(.80, .62, s)); k = mx(sand, k, ss(2.7, 3.6, y + f)); c.push(...k.map(v => Math.pow(v, 1.9) * (.85 + .3 * N2(x * 1.7, z * 1.7)))) } g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
    const isl = new T.Group(); isl.position.set(ISLE.x, 0, ISLE.z); isl.scale.y = .8; scene.add(isl); const gm = grain.clone(); gm.needsUpdate = true; gm.repeat.set(16, 16); mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: .95, bumpMap: gm, bumpScale: .5 }), isl, false);
    // أشجار: كتل أقل وأكبر، وورقها مرسوم بالخامة بدل المثلثات
    const leaf = canvas(256, 256, (g, w, h) => { g.fillStyle = '#8f8f8f'; g.fillRect(0, 0, w, h); seed = 23; for (let i = 0; i < 1500; i++) { const x = rnd() * w, y = rnd() * h, k = Math.round(70 + rnd() * 185), r = 3 + rnd() * 5; g.fillStyle = `rgba(${k},${k},${Math.round(k * .8)},.75)`; for (const a of [0, w, -w]) { g.beginPath(); g.ellipse(x + a, y, r, r * .45, rnd() * 3.14, 0, 7); g.fill() } } }); leaf.encoding = T.sRGBEncoding; leaf.repeat.set(3, 2);
    const blob = new T.SphereGeometry(1, 7, 5), bp = blob.attributes.position; for (let i = 0; i < bp.count; i++) { const k = .84 + .34 * N2(bp.getX(i) * 2.3 + 5, bp.getY(i) * 2.3 + bp.getZ(i) * 1.9); bp.setXYZ(i, bp.getX(i) * k, bp.getY(i) * k * .84, bp.getZ(i) * k) } blob.computeVertexNormals();
    const tr = []; seed = 99; for (let q = 0; tr.length < 640 && q < 60000; q++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * ISLE.r * .95, x = Math.cos(a) * r, z = Math.sin(a) * r, y = ht(x, z), sl = Math.abs(ht(x + .8, z) - y) + Math.abs(ht(x, z + .8) - y); if (y > 3.2 && sl < 2.7 && !tr.some(p => (p[0] - x) ** 2 + (p[2] - z) ** 2 < 2.1)) tr.push([x, y, z]) }
    const im = new T.InstancedMesh(blob, new T.MeshStandardMaterial({ map: leaf, roughness: 1, bumpMap: leaf, bumpScale: .5 }), tr.length), C = new T.Color(); tr.forEach(([x, y, z], i) => { const s = 1.35 + rnd() * 1.75; im.setMatrixAt(i, M4.compose(V(x, y + s * .3, z), Q.setFromAxisAngle(up, rnd() * 6), V(s, s * (.75 + rnd() * .45), s))); im.setColorAt(i, C.setHSL(.235 + rnd() * .075, .72, .17 + rnd() * .17)) }); isl.add(im);
    // نخيل: جذع منحني وسعف حقيقي
    const fr = []; for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283 + (k % 2) * .2, el = .35 + (k % 3) * .28, L = 3.7; for (let i = 1; i < 13; i++) { const q = i / 13, at = u => V(Math.cos(a) * L * u * Math.cos(el * .4), L * (u * Math.sin(el) - u * u * 1.05), Math.sin(a) * L * u * Math.cos(el * .4)), p = at(q), d = at(q + .03).sub(p).normalize(), sd = V(-Math.sin(a), 0, Math.cos(a)), w = Math.sin(Math.PI * Math.pow(q, .7)) * .95 + .1; for (const s of [1, -1]) { const e = p.clone().addScaledVector(sd, s * w).addScaledVector(d, .5).add(V(0, -.34 * w, 0)), b = p.clone().addScaledVector(d, .4); fr.push(p, b, e) } } }
    const fg = new T.BufferGeometry().setFromPoints(fr); fg.computeVertexNormals(); const tg = new T.TubeGeometry(new T.CatmullRomCurve3([V(0, -1, 0), V(.25, 2, 0), V(.9, 4.4, 0), V(1.9, 6.6, 0)]), 7, .17, 5); fg.translate(1.9, 6.6, 0);
    const pl = [], PN = 62; seed = 41; while (pl.length < PN) { const a = rnd() * 6.283, r = ISLE.r * (.5 + rnd() * .44), x = Math.cos(a) * r, z = Math.sin(a) * r, y = ht(x, z); if (y > 1.5 && y < 9) pl.push([x, y, z]) }
    const t1 = new T.InstancedMesh(tg, new T.MeshStandardMaterial({ color: 0x8d6b47, roughness: 1 }), PN), t2 = new T.InstancedMesh(fg, new T.MeshStandardMaterial({ color: 0x6fae22, roughness: .6, side: T.DoubleSide, emissive: 0x2c5a08, emissiveIntensity: .35 }), PN); pl.forEach(([x, y, z], i) => { const s = .9 + rnd() * .65; M4.compose(V(x, y, z), Q.setFromAxisAngle(up, rnd() * 6.3), V(s, s, s)); t1.setMatrixAt(i, M4); t2.setMatrixAt(i, M4) }); isl.add(t1, t2);
    const cnt = (g, n) => (g.index ? g.index.count : g.attributes.position.count) / 3 * n; isle = isl; trees = cnt(blob, tr.length) + cnt(fg, PN) + cnt(tg, PN);
    const rg = new T.DodecahedronGeometry(1, 1), rp = rg.attributes.position; for (let i = 0; i < rp.count; i++) { const k = .8 + .4 * N2(rp.getX(i) * 2 + 3, rp.getY(i) * 2 + rp.getZ(i)); rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k * .75, rp.getZ(i) * k) } rg.computeVertexNormals(); const ri = new T.InstancedMesh(rg, new T.MeshStandardMaterial({ color: 0xa08470, roughness: .95, flatShading: true }), 80); for (let i = 0; i < 80; i++) { const a = rnd() * 6.283, r = ISLE.r * (.9 + rnd() * .16), s = .7 + rnd() * 2.3, x = Math.cos(a) * r, z = Math.sin(a) * r; ri.setMatrixAt(i, M4.compose(V(x, Math.max(ht(x, z), -.4) + s * .2, z), Q.setFromEuler(new T.Euler(rnd() * 3, rnd() * 3, rnd())), V(s, s, s))) } isl.add(ri) }

  /* ---------- الكراكن القديم: محفوظ للمقارنة في مرحلته، وما ينبني الحين ---------- */
  const oldKraken = () => {
  const kr = new T.Group(); kr.position.set(-3, -25, 15); kr.rotation.y = Math.PI; scene.add(kr); // وجهه للكاميرا
  const skinB = grain.clone(); skinB.needsUpdate = true; skinB.repeat.set(5, 9); const skin = new T.MeshStandardMaterial({ color: 0x8d4b93, roughness: .36, bumpMap: skinB, bumpScale: .35, emissive: 0x3a2050 }), suck = new T.MeshStandardMaterial({ color: 0xdda2a8, roughness: .45, emissive: 0x3a2026 });
  { const g = new T.SphereGeometry(1, 72, 56), p = g.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const up2 = cl(y), dn = cl(-y), w = 1 + .28 * ss(-.35, .55, y) - .26 * ss(.55, 1, y), b = 1 + .025 * Math.sin(x * 11 + y * 7) * Math.sin(z * 9 + y * 5); p.setXYZ(i, x * 5.2 * w * b * (1 - dn * .12), y * 6.2 * (1 + up2 * .55), (z * 5 * w * b) - up2 * up2 * 4.2) } g.computeVertexNormals(); mesh(g, skin, kr, false);
    for (const s of [1, -1]) { const soc = mesh(new T.SphereGeometry(1.75, 30, 20), skin, kr, false); soc.scale.set(1.1, .95, .75); soc.position.set(s * 3.15, -1.15, 4.3);
      const up1 = mesh(new T.SphereGeometry(1.4, 34, 18, 0, 6.2832, 0, 1.06), skin, kr, false); up1.position.set(s * 3.25, -1.2, 5.02); up1.rotation.set(.5, 0, s * .52, 'ZXY'); const lo = mesh(new T.SphereGeometry(1.34, 34, 14, 0, 6.2832, 0, .95), skin, kr, false); lo.position.copy(up1.position); lo.rotation.set(Math.PI - .42, 0, s * .1, 'ZXY');
      const c = [V(s * 1.15, -.85, 5.9), V(s * 2.2, .2, 6.3), V(s * 3.5, .85, 5.95), V(s * 5, 1, 4.5)]; mesh(new T.TubeGeometry(new T.CatmullRomCurve3(c), 30, .42, 12), skin, kr, false) } }
  const eyeM = new T.ShaderMaterial({ uniforms: { t: U.t, look: { value: new T.Vector2() } }, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;uniform float t;uniform vec2 look;void main(){vec3 n=normalize(p);vec2 q=n.xy-look*.22;float r=length(q);float b=mod(t,6.1);float lid=b<.24?abs(b-.12)/.12:1.;vec3 c=mix(vec3(1.,.82,.22),vec3(.85,.28,.02),smoothstep(.1,.72,r));c*=.8+.35*sin(atan(q.y,q.x)*42.)*smoothstep(.12,.5,r);float s=smoothstep(.02,.055,abs(q.x)-.115*(1.-pow(min(abs(q.y)/.6,1.),2.)));c*=s;c*=1.-smoothstep(.66,.78,r);c+=pow(max(dot(n,normalize(vec3(-.35,.5,.8))),0.),60.)*1.4;if(abs(n.y)>lid*.78)c=vec3(.07,.025,.09);gl_FragColor=vec4(c,1.);}' });
  for (const s of [1, -1]) { const e = new T.Mesh(new T.SphereGeometry(1.22, 36, 24), eyeM); e.position.set(s * 3.25, -1.2, 5.05); e.rotation.y = s * .3; kr.add(e) }
  const ARM = 8, SEG = 64, RAD = 12, SK = 30, arms = []; const skI = new T.InstancedMesh(new T.TorusGeometry(.62, .3, 8, 14), suck, ARM * SK * 2); skI.frustumCulled = false; kr.add(skI);
  for (let i = 0; i < ARM; i++) { const g = new T.BufferGeometry(), ix = [], uv = []; g.setAttribute('position', new T.BufferAttribute(new Float32Array((SEG + 1) * (RAD + 1) * 3), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array((SEG + 1) * (RAD + 1) * 3), 3)); for (let a = 0; a <= SEG; a++) for (let b = 0; b <= RAD; b++) { uv.push(b / RAD * .5, a / SEG * 2); if (a < SEG && b < RAD) { const q = a * (RAD + 1) + b, w = q + RAD + 1; ix.push(q, q + 1, w, w, q + 1, w + 1) } } g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); const m = mesh(g, skin, kr, false); m.frustumCulled = false; arms.push(g) }
  //         زاوية الخروج، المدى، الارتفاع، حجم اللفة
  const spec = [[.42, 14, 30, 2.9], [2.72, 14.5, 33, 3.1], [-.15, 17, 13, 3.2], [3.3, 17, 15, 3.2], [.95, 9, 7, 2.4], [2.2, 9, 6, 2.4], [-.9, 13, 40, 3.2], [4.05, 13, 38, 3.2]];
  const a0 = V(), b0 = V(), tan = V(), nor = V(), bin = V(), one = V(1, 1, 1), X = V(0, 0, 1);
  function armAt(i, s, t, o) { const [f, R, Y, c] = spec[i]; const k = cl((s - .56) / .44), th = k * 8.2, q = c * (1 - k * .74) * ss(0, .22, k); s = s < .56 ? s : .56 + (s - .56) * .3; const g = f + Math.sin(t * .42 + i * 1.7 + s * 2.6) * .24 * s, r = 3.4 + R * Math.sin(Math.min(s * 1.25, 1) * 1.5708) * (1 - .18 * s); o.set(Math.cos(g) * (r - (1 - Math.cos(th)) * q), -4.6 - 3.2 * Math.sin(s * 3.1) + Y * Math.pow(s, 1.5) + Math.sin(th) * q + Math.sin(t * .6 + i * 2 + s * 4) * .7 * s, Math.sin(g) * (r - (1 - Math.cos(th)) * q)); return o }
  upd.push((t, uw) => { if (uw < .5) return; let n = 0;
    for (let i = 0; i < ARM; i++) { const P = arms[i].attributes.position.array, N = arms[i].attributes.normal.array; nor.set(0, -1, 0); let sg = 0;
      for (let a = 0; a <= SEG; a++) { const s = a / SEG; armAt(i, s, t, a0); armAt(i, s + .004, t, b0); tan.copy(b0).sub(a0).normalize(); nor.addScaledVector(tan, -nor.dot(tan)).normalize(); bin.crossVectors(tan, nor); const w = 1.72 * Math.pow(1 - s, .82) + .09;
        for (let b = 0; b <= RAD; b++) { const q = b / RAD * 6.2832, c = Math.cos(q), d = Math.sin(q), o = (a * (RAD + 1) + b) * 3, x = nor.x * c + bin.x * d, y = nor.y * c + bin.y * d, z = nor.z * c + bin.z * d, fl = c > .6 ? .9 : 1; P[o] = a0.x + x * w * fl; P[o + 1] = a0.y + y * w * fl; P[o + 2] = a0.z + z * w * fl; N[o] = x; N[o + 1] = y; N[o + 2] = z }
        if (a % 2 === 0 && a / 2 < SK) for (const sd of [1, -1]) { const z = w * .44; b0.copy(a0).addScaledVector(nor, w * .86).addScaledVector(bin, sd * w * .42); Q.setFromUnitVectors(X, nor); skI.setMatrixAt(n++, M4.compose(b0, Q, one.set(z, z, z))) } }
      arms[i].attributes.position.needsUpdate = arms[i].attributes.normal.needsUpdate = true }
    skI.count = n; skI.instanceMatrix.needsUpdate = true });

  };

  /* ---------- تحت الماء: لون الماء، أشعة الشمس، الفقاعات، القاع ---------- */
  const under = new T.Group(); scene.add(under); under.visible = false;
  const back = new T.Mesh(new T.SphereGeometry(5, 32, 24), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}', fragmentShader: 'varying vec3 d;' + WATER + 'float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}void main(){float y=normalize(d).y;gl_FragColor=vec4(W(max(-cameraPosition.y-y*16.,0.))+(h(gl_FragCoord.xy)-.5)*.008,1.);}' })); back.frustumCulled = false; back.renderOrder = -6; under.add(back);
  { // أشعة الشمس: شرائح تواجه الكاميرا حول محورها، وتخف كل ما نزلنا
    const N = 20, g = new T.InstancedBufferGeometry(), b = [], k = []; g.setIndex([0, 1, 2, 2, 1, 3]); g.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], 3)); seed = 17; for (let i = 0; i < N; i++) { b.push(-24 + rnd() * 46, -14 + rnd() * 44); k.push(1.3 + rnd() * 3.6, 15 + rnd() * 24, rnd() * 6.3, .5 + rnd() * .6) } b.push(BONES.x - 15, BONES.z - 9); k.push(6.5, 52, 1, 1.15);
    g.setAttribute('b', new T.InstancedBufferAttribute(new Float32Array(b), 2)); g.setAttribute('k', new T.InstancedBufferAttribute(new Float32Array(k), 4)); g.instanceCount = N + 1;
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { t: U.t, sink: U.sink }, vertexShader: 'attribute vec2 b;attribute vec4 k;varying vec3 u;varying float f;uniform float t;void main(){vec3 a=normalize(vec3(.32,-1.,.20)),o=vec3(b.x,.4,b.y)+a*k.y*position.y,s=normalize(cross(a,cameraPosition-o));vec3 p=o+s*(position.x-.5)*k.x*(1.+position.y*.7);u=vec3(position.xy,k.w);f=k.z;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
      fragmentShader: 'varying vec3 u;varying float f;uniform float t,sink;void main(){float a=sin(u.x*3.1416);a*=a*(.72+.28*sin(u.x*17.+f*3.+t*.35));a*=pow(1.-u.y,1.25)*smoothstep(0.,.05,u.y)*(.6+.4*sin(t*.45+f))*u.z;float deep=f==1.?mix(1.,.42,sink):pow(1.-sink,1.3);gl_FragColor=vec4(mix(vec3(.30,.66,.74),vec3(.40,.38,.62),sink)*a*.30*deep,1.);}' });
    const s = new T.Mesh(g, m); s.frustumCulled = false; s.renderOrder = 4; under.add(s) }
  { // الفقاعات: حول الكاميرا دايم، وتكثر لحظة النزول
    const N = 340, a = new Float32Array(N * 4), g = new T.BufferGeometry(); seed = 31; for (let i = 0; i < N * 4; i++) a[i] = rnd(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute('s', new T.BufferAttribute(a, 4));
    const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: U.t, burst: U.burst, sink: U.sink, px: { value: 800 } }, vertexShader: `attribute vec4 s;uniform float t,burst,px,sink;varying float o;void main(){float sp=.9+s.w*1.6+burst*3.,y=${BED.toFixed(1)}+mod(s.y*44.+t*sp,44.);vec2 c=cameraPosition.xz,q=c+mod(s.xz*44.-c,44.)-22.;q+=vec2(sin(t*1.7+s.x*40.),cos(t*1.4+s.z*40.))*.22;vec4 v=viewMatrix*vec4(q.x,y,q.y,1.);float on=step(s.w,mix(.30,.16,sink)+burst),z=mix(.07,.30,s.x*s.x*s.x)*(1.+burst*.6);o=on*smoothstep(1.2,3.,-v.z)*smoothstep(30.,12.,-v.z)*smoothstep(-.3,-1.6,y);gl_Position=projectionMatrix*v;gl_PointSize=min(px*z/max(-v.z,.5),60.);}`,
      fragmentShader: 'varying float o;void main(){vec2 p=gl_PointCoord*2.-1.;float r=length(p);if(r>1.||o<.01)discard;float e=smoothstep(.55,.96,r)*smoothstep(1.,.93,r),h=smoothstep(.34,.0,length(p-vec2(-.36,-.38)));gl_FragColor=vec4(.84,.97,1.,(e*.62+h*.85+.05)*o);}' });
    const p = new T.Points(g, m); p.frustumCulled = false; p.renderOrder = 5; under.add(p); under.userData.px = m.uniforms.px }
  { // القاع: رمل بتموّجات ونور يرقص، وبقعة أنعم تنتظر كومة العظام
    const g = new T.PlaneGeometry(260, 260, 72, 72); g.rotateX(-Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x - BONES.x, z - BONES.z); p.setY(i, (Math.sin(x * .07 + 1) * Math.cos(z * .09) * 1.5 + Math.sin(x * .17 + z * .13) * .5) * ss(7, 26, r) + ss(40, 120, r) * 7) }
    const m = new T.ShaderMaterial({ uniforms: { t: U.t, wt: U.wt }, vertexShader: 'varying vec3 P;void main(){vec4 w=modelMatrix*vec4(position,1.);P=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}', fragmentShader: `varying vec3 P;uniform float t;uniform sampler2D wt;${WATER}
      float R(vec2 p){float n=texture2D(wt,p*.017).g,m=texture2D(wt,p.yx*.05+.4).g;float a=dot(p,vec2(.86,.5))*2.3+n*9.+m*2.;return (sin(a)*.5+.5)*(.35+.65*n)+m*.35;}
      void main(){vec2 p=P.xz;float e=.09,h=R(p);vec3 n=normalize(vec3(h-R(p+vec2(e,0.)),.55,h-R(p+vec2(0.,e))));vec3 v=cameraPosition-P;float D=length(v);
       float g=texture2D(wt,p*.33).g*.5+texture2D(wt,p*1.3).g*.5,l=max(dot(n,normalize(vec3(-.45,.8,-.35))),0.);vec2 c=p*.055+n.xz*.05;float ca=min(texture2D(wt,c+vec2(t*.011,t*.004)).b,texture2D(wt,c*1.31-vec2(t*.009,-t*.007)).b);
       float s=length((p-vec2(${BONES.x.toFixed(1)},${BONES.z.toFixed(1)}))*vec2(1.,1.25)),pool=exp(-s*s*.011);
       vec3 a=mix(vec3(.46,.40,.50),vec3(.86,.78,.72),h*.55+g*.3);vec3 k=a*(vec3(.20,.18,.33)+l*(vec3(.16,.19,.34)+pool*vec3(.58,.54,.56)))+ca*(.10+pool*.34)*vec3(.72,.76,.95);
       float uy=-v.y/D;gl_FragColor=vec4(mix(k,W(max(-cameraPosition.y-uy*16.,0.)),1.-exp(-pow(D*.027,1.7))),1.);}` });
    const s = new T.Mesh(g, m); s.position.y = BED; under.add(s) }
  // ضوء متراقص على بدن السفينة تحت الماء
  const hullM = ship.children[0].children[0].material; hullM.onBeforeCompile = s => { s.uniforms.t = U.t; s.uniforms.wt = U.wt; s.fragmentShader = 'uniform float t;uniform sampler2D wt;\n' + s.fragmentShader.replace('#include <fog_fragment>', `if(fogDensity>.01){vec3 wp=cameraPosition+vFP*mat3(viewMatrix);vec2 c=wp.xz*.09+wp.y*vec2(.07,.05);float ca=min(texture2D(wt,c+vec2(t*.018,0.)).b,texture2D(wt,c*1.3-vec2(0.,t*.02)).b);float b=smoothstep(.2,-1.2,wp.y);gl_FragColor.rgb=mix(gl_FragColor.rgb,gl_FragColor.rgb*vec3(.62,1.04,1.12)+vec3(.015,.07,.10),b)+ca*.34*b*vec3(.6,.95,1.);}\n#include <fog_fragment>`) };

  /* ---------- الإضاءة ---------- */
  const sun = new T.DirectionalLight(0xfff3da, 3.1); sun.position.copy(U.sun.value).multiplyScalar(70); sun.castShadow = true; sun.shadow.mapSize.set(SHIP.shadow, SHIP.shadow); sun.target.position.set(SHIP.mid, 9, 0); sun.position.add(sun.target.position); scene.add(sun.target); Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 20, far: 130 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .05;
  const hemi = new T.HemisphereLight(0x9cc8ff, 0x1c6a78, .55), fill = new T.DirectionalLight(0x7fe3f0, 0); fill.position.set(6, -14, -30); scene.add(sun, hemi, fill);
  scene.fog = new T.FogExp2(0x8fc4f5, .0021); const fogUp = new T.Color(.13, .42, .86);
  const mats = new Set(); scene.traverse(o => o.material && o.material.isMeshStandardMaterial && mats.add(o.material));
  mats.forEach(m => { m.color.convertSRGBToLinear(); m.emissive.convertSRGBToLinear() }); // الألوان المكتوبة بالهكس لازم تتحول، وإلا تطلع باهتة
  const rig = hullG.children[1], sails = hullG.children[2];
  function mood(uw, depth) { const k = ss(4, 36, depth); U.sink.value = uw ? k : 0; dome.visible = !uw; spray.visible = !uw; isle.visible = !uw; flag.visible = rig.visible = sails.visible = !uw; under.visible = uw; scene.fog.color.copy(fogUp); scene.fog.density = uw ? .021 : .0021;
    sun.intensity = uw ? lerp(1.1, .1, k) : 2.15; hemi.intensity = uw ? lerp(.9, .2, k) : .34; fill.intensity = uw ? lerp(1.25, .1, k) : 0; mats.forEach(m => m.envMapIntensity = (m.metalness > .5 ? 1.15 : .42) * (uw ? .3 : 1)) }
  function env(renderer) { const s = new T.Scene(), o = new T.Mesh(new T.SphereGeometry(5, 32, 20), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 d;${SKY}void main(){vec3 n=normalize(d);vec3 c=n.y>0.?sky(n)*.9+vec3(.5,.5,.48)*smoothstep(.3,.0,n.y)*.5:vec3(.01,.16,.2);c+=vec3(1.,.93,.8)*pow(max(dot(n,normalize(vec3(-.42,.74,-.52))),0.),40.)*7.;gl_FragColor=vec4(c,1.);\n#include <encodings_fragment>\n}` })); s.add(o); const r = new T.PMREMGenerator(renderer).fromScene(s, .02); scene.environment = r.texture }
  return { scene, U, mood, env, waveY, ship, sun, aimFlag, under, trees: Math.round(trees), step(t) { U.t.value = t; for (const f of upd) f(t) } };
}
