/* عالم "أطعم الكراكن" ثلاثي الأبعاد. كل شي هنا مجسم حقيقي مبني بالكود على Three.js r128.
   الترتيب: أدوات ← بحر وسماء ← سفينة ← جزيرة ← كراكن ← تحت الماء */
// مقاس السفينة الجديدة بوحدات العالم. half وbeam: نصف طول ونصف عرض البدن عند خط الماء
const SHIP = { s: 1.35, x: 0, y: 0, mid: -.6, half: 10.5, beam: 3.35, bow: 10.3, flag: [-1.25, 22.2, 0], shadow: 2048 };
function makeWorld(T, normals, model) {
  const V = (x, y, z) => new T.Vector3(x, y, z), lerp = (a, b, k) => a + (b - a) * k;
  const cl = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b), ss = (a, b, v) => { v = cl((v - a) / (b - a)); return v * v * (3 - 2 * v) };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const scene = new T.Scene(), U = { t: { value: 0 }, nm: { value: normals }, sun: { value: V(-.42, .74, -.52).normalize() } };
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
   float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
   float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}`;
  { // شبكة دائرية: كثيفة حول السفينة وتخف للأفق
    const R = 170, S = 220, p = [], ix = []; for (let i = 0; i <= R; i++) { const r = Math.pow(i / R, 3.1) * 900 + i * .22; for (let j = 0; j <= S; j++) { const a = j / S * Math.PI * 2; p.push(Math.cos(a) * r, 0, Math.sin(a) * r) } }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; ix.push(a, a + 1, b, b, a + 1, b + 1) }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix);
    const gl = W.map(w => `{float f=${w.k.toFixed(5)}*dot(vec2(${w.x.toFixed(4)},${w.z.toFixed(4)}),p.xz)-${w.w.toFixed(4)}*t,s=sin(f),c=cos(f);d+=vec3(${(w.x * w.A * .75).toFixed(4)}*c,${w.A.toFixed(4)}*s,${(w.z * w.A * .75).toFixed(4)}*c);n-=vec3(${(w.x * w.k * w.A).toFixed(5)}*c,${(w.k * w.A * .75).toFixed(5)}*s,${(w.z * w.k * w.A).toFixed(5)}*c);}`).join('\n');
    const m = new T.ShaderMaterial({ side: T.DoubleSide, lights: true, uniforms: Object.assign(T.UniformsUtils.clone(T.UniformsLib.lights), { t: U.t, nm: U.nm, sun: U.sun }),
      vertexShader: `uniform float t;varying vec3 P,N;varying float H;
#include <common>
#include <shadowmap_pars_vertex>
void main(){vec3 p=position,d=vec3(0.),n=vec3(0.,1.,0.);${gl}
        float k=1.-smoothstep(60.,330.,length(p.xz));d*=k;n=mix(vec3(0.,1.,0.),n,k);P=p+d;N=n;H=d.y;vec4 worldPosition=vec4(P,1.);vec3 transformedNormal=mat3(viewMatrix)*normalize(n);
#include <shadowmap_vertex>
gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}`,
      fragmentShader: `uniform float t;uniform sampler2D nm;uniform vec3 sun;varying vec3 P,N;varying float H;
#include <common>
#include <packing>
uniform bool receiveShadow;
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${SKY}
       void main(){vec3 e=cameraPosition-P;float D=length(e);vec3 v=e/D;
        vec2 q=P.xz;vec3 a=texture2D(nm,q*.021+vec2(t*.011,t*.007)).xzy*2.-1.,b=texture2D(nm,q*.067-vec2(t*.02,-t*.013)).xzy*2.-1.,c=texture2D(nm,q.yx*.19+vec2(t*.05,t*.03)).xzy*2.-1.;
        float far=exp(-D*.006);vec3 n=normalize(N+vec3(a.x+b.x*.8+c.x*.42*far,0.,a.z+b.z*.8+c.z*.42*far)*(.2*far+.05));
        float is=length(q-vec2(${ISLE.x}.,${ISLE.z}.));
        if(!gl_FrontFacing){ // نشوف السطح من تحت
          vec3 w=normalize(vec3(n.x*1.6,-1.,n.z*1.6));float k=max(dot(v,w),0.);float s=smoothstep(.55,.9,k);
          vec3 u=mix(vec3(.0,.10,.17),vec3(.10,.62,.72),s)+pow(s,3.)*vec3(.35,.6,.55)*(.6+.8*vn(q*.6+t*.6));
          u=mix(vec3(.002,.045,.092),u,exp(-pow(D*.024,1.5)));gl_FragColor=vec4(u,1.);
        }else{
        float f=.02+.98*pow(1.-max(dot(n,v),0.),5.);f=min(f,.72);float shd=getShadowMask();vec2 s=(q-vec2(${SHIP.mid.toFixed(2)},0.))/vec2(${(SHIP.half/14).toFixed(4)},${(SHIP.beam/4).toFixed(4)});
        vec3 r=reflect(-v,n);r.y=abs(r.y);
        float sh=1.-smoothstep(${ISLE.r}.-2.,${ISLE.r}.+34.,is);
        vec3 body=mix(vec3(.002,.085,.19),vec3(.0,.19,.27),smoothstep(-.7,.9,H)*.75+max(dot(n.xz,v.xz),0.)*.7);
        body=mix(body,vec3(.02,.55,.52),sh*.85);body+=vec3(.0,.20,.17)*pow(max(H+.35,0.),2.)*.55;
        vec2 o=s/vec2(14.7,4.35);float hd=length(o);float no=vn(q*1.1+vec2(t*1.1,0.))*.55+vn(q*3.1-vec2(-t*1.7,t*.3))*.45;
        body*=mix(.42,1.,smoothstep(.95,1.9,hd))*mix(.2,1.,shd);
        vec3 col=mix(body,sky(r)*mix(.48,1.,shd),f);
        float sp=max(dot(r,sun),0.);col+=vec3(1.,.95,.82)*(pow(sp,900.)*26.+pow(sp,90.)*.5)*shd;
        float foam=smoothstep(.52,.95,H*.62+no*.52)*.75;                                    // قمم الموج
        foam+=smoothstep(1.34,1.,hd)*smoothstep(.44,.74,no+.2*smoothstep(1.14,1.,hd))*.9;      // حول البدن
        float bow=smoothstep(9.,15.,s.x)*smoothstep(5.2,1.4,abs(abs(s.y)-(17.5-s.x)*.55))*step(s.x,18.);foam+=bow*smoothstep(.34,.6,no)*.95;
        float wk=-s.x-13.;foam+=smoothstep(0.,4.,wk)*exp(-wk*.035)*smoothstep(3.6+wk*.13,1.2,abs(s.y))*smoothstep(.36,.66,no);
        float sb=is-${ISLE.r}.+3.+sin(atan(q.y-${ISLE.z}.,q.x-(${ISLE.x}.))*9.)*1.6;foam+=smoothstep(2.6,0.,abs(sb-1.8-sin(t*.7)*1.2))*smoothstep(.25,.6,no);
        col=mix(col,vec3(.86,.95,.97)*(.82+.25*no)*mix(.55,1.,shd),clamp(foam,0.,1.));
        col=mix(col,vec3(.12,.40,.82),1.-exp(-pow(D*.0031,1.6)));gl_FragColor=vec4(col,1.);}
        #include <tonemapping_fragment>
        #include <encodings_fragment>
       }` });
    const s = new T.Mesh(g, m); s.frustumCulled = false; s.receiveShadow = true; scene.add(s) }
  const skyMat = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: { t: U.t, sun: U.sun, clouds: { value: 1 } }, vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
    fragmentShader: `varying vec3 d;uniform float t,clouds;uniform vec3 sun;${SKY}
     float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<6;i++){s+=a*vn(p);p=p*2.07+vec2(3.1,1.7);a*=.5;}return s;}
     void main(){vec3 n=normalize(d),c=sky(n);float y=n.y;
      if(clouds>.5&&y>-.02){vec2 p=vec2(atan(n.x,n.z)*6.2+t*.003,y*9.5);float big=vn(p*vec2(.62,.8)+7.3),f=fb(p*1.5)*.62+big*.52;
       float th=.655+.20*smoothstep(.16,.5,y)+.10*smoothstep(.05,-.02,y),k=smoothstep(th,th+.085,f);
       float up=fb(p*1.5+vec2(-.10,.22))*.62+vn((p+vec2(0.,.15))*vec2(.62,.8)+7.3)*.52;float li=clamp(.62+(f-up)*3.4,0.,1.);
       c=mix(c,mix(vec3(.45,.60,.80),vec3(1.05,1.04,1.0),li),k*.96);}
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
  { // الراية الحمراء على أعلى صاري
    const g = grid(64, 6, (u, v) => V(u * 11.5, (v - .5) * lerp(1.45, .12, Math.pow(u, .9)) - u * u * .9, 0)), m = new T.MeshStandardMaterial({ color: 0xa8140f, roughness: .8, side: T.DoubleSide, emissive: 0x7a0805, emissiveIntensity: .3 });
    const wv = 'float wa=uv.x*9.-t*5.2;', mv = 'vec3 transformed=position;transformed.z+=sin(uv.x*9.-t*5.2)*.95*uv.x;transformed.y+=sin(uv.x*7.5-t*3.4)*.55*uv.x;';
    m.onBeforeCompile = s => { s.uniforms.t = U.t; s.vertexShader = 'uniform float t;\n' + s.vertexShader.replace('#include <beginnormal_vertex>', wv + 'vec3 objectNormal=normalize(vec3(-cos(wa)*.75*uv.x,0.,1.));').replace('#include <begin_vertex>', mv) };
    const f = mesh(g, m), d = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }); d.onBeforeCompile = s => { s.uniforms.t = U.t; s.vertexShader = 'uniform float t;\n' + s.vertexShader.replace('#include <uv_pars_vertex>', '').replace('#include <uv_vertex>', '').replace('#include <begin_vertex>', mv) }; f.customDepthMaterial = d; f.receiveShadow = false;
    const q = SHIP.flag; f.position.set(q[0] * SHIP.s + SHIP.x, q[1] * SHIP.s + SHIP.y, q[2] * SHIP.s); f.rotation.y = .5 }
  // رذاذ المقدمة
  const SP = 220, sp = new Float32Array(SP * 3), sg = new T.BufferGeometry(); sg.setAttribute('position', new T.BufferAttribute(sp, 3)); const sr = Array.from({ length: SP }, () => [rnd(), rnd(), rnd(), rnd()]);
  const dot = canvas(64, 64, g => { const q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(.35, 'rgba(255,255,255,.6)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64) });
  const spray = new T.Points(sg, new T.PointsMaterial({ map: dot, size: .6, transparent: true, opacity: .55, depthWrite: false, color: 0xf2fbff })); spray.frustumCulled = false; scene.add(spray);
  upd.push(t => { for (let i = 0; i < SP; i++) { const [a, b, c, d] = sr[i], k = (t * (.55 + a * .3) + b) % 1, s = i % 2 ? 1 : -1, pw = .6 + .5 * Math.sin(t * 1.25); sp[i * 3] = SHIP.bow - k * (3 + c * 4); sp[i * 3 + 1] = .1 + (1.7 + 2.3 * d * pw) * k * (1 - k) * 2.3; sp[i * 3 + 2] = s * (.35 + k * (1.7 + a * 2.1)) } sg.attributes.position.needsUpdate = true });
  // تركب الموج نفسه: أربع نقط حول البدن من معادلة البحر
  const BL = SHIP.half * .72, BW = SHIP.beam * .85;
  upd.push(t => { const c = SHIP.mid, a = waveY(c + BL, 0, t), b = waveY(c - BL, 0, t), e = waveY(c, BW, t), d = waveY(c, -BW, t); ship.position.y = (a + b + e + d) / 4 * .9; ship.rotation.z = Math.atan2(a - b, BL * 2) * .9; ship.rotation.x = Math.atan2(d - e, BW * 2) * .42 + Math.sin(t * .6) * .022 });

  /* ---------- الجزيرة ---------- */
  { const N2 = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = ss(0, 1, x - i), g = ss(0, 1, y - j), h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }; return lerp(lerp(h(i, j), h(i + 1, j), f), lerp(h(i, j + 1), h(i + 1, j + 1), f), g) };
    const fb = (x, y) => N2(x, y) * .5 + N2(x * 2.1, y * 2.1) * .27 + N2(x * 4.3, y * 4.3) * .15 + N2(x * 8.9, y * 8.9) * .08;
    const ht = (x, z) => { const r = Math.hypot(x, z) / ISLE.r + (fb(x * .05 + 9, z * .05) - .5) * .42, b = ss(1.02, .72, r) * 2.6 - ss(.98, 1.25, r) * 5; let p = ss(.66, .16, Math.hypot(x - 5, z * 1.05) / ISLE.r + (fb(x * .07, z * .07 + 4) - .5) * .5) * 30, q = ss(.3, .08, Math.hypot(x + 17, z + 6) / ISLE.r + (fb(x * .09, z * .09) - .5) * .25) * 17; p = Math.max(p, q); const st = 6.5; p = p * .42 + (Math.floor(p / st) + ss(.25, .8, p / st % 1)) * st * .58; return b + p * (.82 + fb(x * .13, z * .13) * .42) };
    const n = 190, sz = ISLE.r * 2.7, g = new T.PlaneGeometry(sz, sz, n, n); g.rotateX(-Math.PI / 2); const P = g.attributes.position, c = []; for (let i = 0; i < P.count; i++) P.setY(i, ht(P.getX(i), P.getZ(i))); g.computeVertexNormals(); const nn = g.attributes.normal;
    const sand = [.93, .80, .55], gr1 = [.10, .30, .05], gr2 = [.24, .46, .09], rk = [.62, .47, .37], rk2 = [.42, .31, .26]; const mx = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), s = nn.getY(i), f = fb(x * .3, z * .3); let k = mx(gr1, gr2, f); k = mx(k, mx(rk2, rk, fb(x * .4, y * .7)), ss(.80, .62, s)); k = mx(sand, k, ss(2.7, 3.6, y + f)); c.push(...k.map(v => Math.pow(v, 1.9) * (.85 + .3 * N2(x * 1.7, z * 1.7)))) } g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
    const isl = new T.Group(); isl.position.set(ISLE.x, 0, ISLE.z); isl.scale.y = .8; scene.add(isl); const gm = grain.clone(); gm.needsUpdate = true; gm.repeat.set(16, 16); mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: .95, bumpMap: gm, bumpScale: .5 }), isl, false);
    // أشجار كثيفة
    const blob = new T.SphereGeometry(1, 10, 7), bp = blob.attributes.position; for (let i = 0; i < bp.count; i++) { const k = .78 + .44 * N2(bp.getX(i) * 3.1 + 5, bp.getY(i) * 3.1 + bp.getZ(i) * 2.3); bp.setXYZ(i, bp.getX(i) * k, bp.getY(i) * k * .82, bp.getZ(i) * k) } blob.computeVertexNormals();
    const tr = []; seed = 99; while (tr.length < 2600) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * ISLE.r * .95, x = Math.cos(a) * r, z = Math.sin(a) * r, y = ht(x, z), sl = Math.abs(ht(x + .8, z) - y) + Math.abs(ht(x, z + .8) - y); if (y > 3.4 && sl < 2.6) tr.push([x, y, z]) }
    const im = new T.InstancedMesh(blob, new T.MeshStandardMaterial({ roughness: 1, bumpMap: grain, bumpScale: .25 }), tr.length), C = new T.Color(); tr.forEach(([x, y, z], i) => { const s = .75 + rnd() * 1.15; im.setMatrixAt(i, M4.compose(V(x, y + s * .35, z), Q.setFromAxisAngle(up, rnd() * 6), V(s, s * (.8 + rnd() * .5), s))); im.setColorAt(i, C.setHSL(.245 + rnd() * .08, .78, .07 + rnd() * .11)) }); isl.add(im);
    // نخيل: جذع منحني وسعف حقيقي
    const fr = []; for (let k = 0; k < 11; k++) { const a = k / 11 * 6.283 + (k % 2) * .2, el = .35 + (k % 3) * .28, L = 3.6; for (let i = 1; i < 22; i++) { const q = i / 22, at = u => V(Math.cos(a) * L * u * Math.cos(el * .4), L * (u * Math.sin(el) - u * u * 1.05), Math.sin(a) * L * u * Math.cos(el * .4)), p = at(q), d = at(q + .03).sub(p).normalize(), sd = V(-Math.sin(a), 0, Math.cos(a)), w = Math.sin(Math.PI * Math.pow(q, .7)) * .95 + .1; for (const s of [1, -1]) { const e = p.clone().addScaledVector(sd, s * w).addScaledVector(d, .5).add(V(0, -.34 * w, 0)), b = p.clone().addScaledVector(d, .24); fr.push(p, b, e) } } }
    const fg = new T.BufferGeometry().setFromPoints(fr); fg.computeVertexNormals(); const tg = new T.TubeGeometry(new T.CatmullRomCurve3([V(0, -1, 0), V(.25, 2, 0), V(.9, 4.4, 0), V(1.9, 6.6, 0)]), 14, .17, 7); fg.translate(1.9, 6.6, 0);
    const pl = []; seed = 41; while (pl.length < 74) { const a = rnd() * 6.283, r = ISLE.r * (.5 + rnd() * .44), x = Math.cos(a) * r, z = Math.sin(a) * r, y = ht(x, z); if (y > 1.5 && y < 9) pl.push([x, y, z]) }
    const t1 = new T.InstancedMesh(tg, new T.MeshStandardMaterial({ color: 0x8d6b47, roughness: 1 }), 74), t2 = new T.InstancedMesh(fg, new T.MeshStandardMaterial({ color: 0x6fae22, roughness: .6, side: T.DoubleSide, emissive: 0x2c5a08, emissiveIntensity: .35 }), 74); pl.forEach(([x, y, z], i) => { const s = .85 + rnd() * .65; M4.compose(V(x, y, z), Q.setFromAxisAngle(up, rnd() * 6.3), V(s, s, s)); t1.setMatrixAt(i, M4); t2.setMatrixAt(i, M4) }); isl.add(t1, t2);
    const rg = new T.DodecahedronGeometry(1, 1), rp = rg.attributes.position; for (let i = 0; i < rp.count; i++) { const k = .8 + .4 * N2(rp.getX(i) * 2 + 3, rp.getY(i) * 2 + rp.getZ(i)); rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k * .75, rp.getZ(i) * k) } rg.computeVertexNormals(); const ri = new T.InstancedMesh(rg, new T.MeshStandardMaterial({ color: 0xa08470, roughness: .95, flatShading: true }), 80); for (let i = 0; i < 80; i++) { const a = rnd() * 6.283, r = ISLE.r * (.9 + rnd() * .16), s = .7 + rnd() * 2.3, x = Math.cos(a) * r, z = Math.sin(a) * r; ri.setMatrixAt(i, M4.compose(V(x, Math.max(ht(x, z), -.4) + s * .2, z), Q.setFromEuler(new T.Euler(rnd() * 3, rnd() * 3, rnd())), V(s, s, s))) } isl.add(ri) }

  /* ---------- الكراكن ---------- */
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

  /* ---------- ضوء تحت الماء وفقاعات ---------- */
  const under = new T.Group(); scene.add(under); const shaft = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { t: U.t }, vertexShader: 'varying vec2 u;varying float k;void main(){u=uv;vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);k=p.x*.7+p.z*.4;gl_Position=projectionMatrix*viewMatrix*p;}', fragmentShader: 'varying vec2 u;varying float k;uniform float t;void main(){float a=sin(u.x*3.1416);a*=a*pow(u.y,1.4)*(.45+.55*sin(t*.5+k));gl_FragColor=vec4(vec3(.16,.62,.66)*a*.2,1.);}' });
  const sh = new T.InstancedMesh(new T.PlaneGeometry(1, 1), shaft, 26); seed = 17; for (let i = 0; i < 26; i++) sh.setMatrixAt(i, M4.compose(V(-26 + rnd() * 54, -14, -14 + rnd() * 40), Q.setFromEuler(new T.Euler(.1, Math.PI + (rnd() - .5) * .5, .3)), V(1.6 + rnd() * 4, 34, 1))); sh.frustumCulled = false; under.add(sh);
  const BN = 240, bp2 = new Float32Array(BN * 3), bg = new T.BufferGeometry(); bg.setAttribute('position', new T.BufferAttribute(bp2, 3)); const br = Array.from({ length: BN }, () => [rnd(), rnd(), rnd()]);
  const bub = canvas(64, 64, g => { const q = g.createRadialGradient(32, 32, 18, 32, 32, 31); q.addColorStop(0, 'rgba(190,255,255,.08)'); q.addColorStop(.8, 'rgba(200,255,255,.75)'); q.addColorStop(1, 'rgba(200,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.beginPath(); g.arc(23, 22, 5, 0, 7); g.fill() });
  const bubbles = new T.Points(bg, new T.PointsMaterial({ map: bub, size: .42, transparent: true, depthWrite: false, opacity: .8 })); bubbles.frustumCulled = false; under.add(bubbles);
  upd.push((t, uw) => { under.visible = kr.visible = uw > .5; if (uw < .5) return; br.forEach(([a, b, c], i) => { const k = (t * (.05 + c * .06) + b) % 1; bp2[i * 3] = -18 + a * 40 + Math.sin(t * 1.4 + i) * .4; bp2[i * 3 + 1] = -30 + k * 29; bp2[i * 3 + 2] = -24 + c * 40 + Math.cos(t * 1.2 + i) * .4 }); bg.attributes.position.needsUpdate = true });

  /* ---------- الإضاءة ---------- */
  const sun = new T.DirectionalLight(0xfff3da, 3.1); sun.position.copy(U.sun.value).multiplyScalar(70); sun.castShadow = true; sun.shadow.mapSize.set(SHIP.shadow, SHIP.shadow); sun.target.position.set(SHIP.mid, 9, 0); sun.position.add(sun.target.position); scene.add(sun.target); Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 20, far: 130 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .05;
  const hemi = new T.HemisphereLight(0x9cc8ff, 0x1c6a78, .55), eyeL = new T.PointLight(0xffa020, 0, 26, 1.4), rimL = new T.DirectionalLight(0x52e0e8, 0); eyeL.position.set(-3, -25.5, 5.5); rimL.position.set(-6, 30, 26); scene.add(sun, hemi, eyeL, rimL);
  scene.fog = new T.FogExp2(0x8fc4f5, .0021);
  const fogUp = new T.Color(.13, .42, .86), fogDn = new T.Color(.002, .045, .092);
  const deepM = new T.Mesh(new T.SphereGeometry(5, 12, 8), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, vertexShader: 'void main(){vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}', fragmentShader: 'void main(){gl_FragColor=vec4(.002,.045,.092,1.);\n#include <tonemapping_fragment>\n#include <encodings_fragment>\n}' })); deepM.frustumCulled = false; deepM.renderOrder = -6; scene.add(deepM);
  const mats = new Set(); scene.traverse(o => o.material && o.material.isMeshStandardMaterial && mats.add(o.material));
  mats.forEach(m => { m.color.convertSRGBToLinear(); m.emissive.convertSRGBToLinear() }); // الألوان المكتوبة بالهكس لازم تتحول، وإلا تطلع باهتة
  function mood(uw) { const d = uw > .5; mats.forEach(m => m.envMapIntensity = (m.metalness > .5 ? 1.15 : .42) * (d ? .22 : 1)); dome.visible = !d; spray.visible = !d; scene.background = null; deepM.visible = d; scene.fog.color.copy(d ? fogDn : fogUp); scene.fog.density = d ? .0235 : .0021; sun.intensity = d ? .6 : 2.15; hemi.intensity = d ? .25 : .34; eyeL.intensity = d ? 5 : 0; rimL.intensity = d ? 3.4 : 0 }
  function env(renderer) { const s = new T.Scene(), m = skyMat.clone(); m.uniforms.sun = U.sun; const o = new T.Mesh(new T.SphereGeometry(5, 32, 20), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 d;${SKY}void main(){vec3 n=normalize(d);vec3 c=n.y>0.?sky(n)*.9+vec3(.5,.5,.48)*smoothstep(.3,.0,n.y)*.5:vec3(.01,.16,.2);c+=vec3(1.,.93,.8)*pow(max(dot(n,normalize(vec3(-.42,.74,-.52))),0.),40.)*7.;gl_FragColor=vec4(c,1.);\n#include <encodings_fragment>\n}` })); s.add(o); const r = new T.PMREMGenerator(renderer).fromScene(s, .02); scene.environment = r.texture }
  let T0 = -1; return { scene, U, mood, env, eyeM, waveY, ship, sun, step(t, uw) { U.t.value = t; for (const f of upd) f(t, uw) } };
}
