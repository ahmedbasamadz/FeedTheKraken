/* ============================================================
   storm.js — عالم الرحلة (WebGL)
   عالمٌ واحدٌ متصل خلف المستند كله. التمرير يقود كاميرا تهبط من صباحٍ
   مشرقٍ فوق البحر إلى هاويةٍ زرقاء داكنة.

   المبادئ:
   · قيمة رياح واحدة تقود البيئة كلها — لا حركة مستقلة لأي كائن.
   · لا ظلامَ مطلق أبدًا: الشمس تغرب فيظهر القمر، ثم فوانيس السفينة.
   · لا مسار postprocessing. التوهّج من قيم HDR + ACES داخل الشيدر.
   · صفر تخصيص ذاكرة في حلقة الرسم (توقّفات جامع القمامة تُقرأ تقطيعًا).

   يُحمَّل فقط إن اجتاز الجهاز الفحص. بديل CSS مبنيٌّ أولًا في الصفحة،
   وهذا تحسينٌ فوقه — إن فشل أو عجز الجهاز، يعود البديل.
   ============================================================ */

import * as THREE from './vendor/three.module.min.js';

/* ============================================================
   ١. الرياح — المحرّك الموحّد
   ============================================================ */
const windAt = (p) => 0.15 + p * 0.50;          // 0.15 → 0.65

/* ============================================================
   ٢. موجات Gerstner — نسخة JS مطابقة لما في الشيدر
   السعة = steepness × wavelength / 2π، مضروبةً في مُعامل الرياح.
   ============================================================ */
const WAVES = [
  [1.0, 0.35, 0.16, 48.0],
  [-0.7, 0.9, 0.14, 29.0],
  [0.45, -1.0, 0.11, 17.0],
  [-1.0, -0.25, 0.08, 9.5],
];
const GRAVITY = 9.8;

/** ارتفاع سطح الماء عند (x,z) في الزمن t — لتعويم السفينة */
function waveHeight(x, z, t, seaScale) {
  let y = 0;
  for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i];
    const k = 6.283185307 / w[3];
    const c = Math.sqrt(GRAVITY / k);
    const nl = Math.hypot(w[0], w[1]);
    const f = k * ((w[0] / nl) * x + (w[1] / nl) * z - c * t);
    y += ((w[2] * seaScale) / k) * Math.sin(f);
  }
  return y;
}

/* ============================================================
   ٣. اللوحة — مفاتيح مُرقّمة على p، تُعاين بصفر تخصيص
   ============================================================ */
const KEYS = [0.0, 0.35, 0.65, 1.0];

const hex = (h) => new THREE.Color(h);
const PAL = {
  // السماء — صباحٌ صافٍ في الأعلى ينحدر إلى هاوية. لا غروب.
  zenith:    [hex(0x1259bd), hex(0x0e4590), hex(0x0a2748), hex(0x030c1c)],
  horizon:   [hex(0xa8cfea), hex(0x6e9cc4), hex(0x2c5680), hex(0x0d2140)],
  haze:      [hex(0xd2e6f5), hex(0x93b6d2), hex(0x3d6288), hex(0x14293f)],
  // الشمس عاليةٌ بيضاء صباحًا، ثم تنخفض ويحلّ القمر — بلا انقطاعٍ للضوء
  sun:       [hex(0xfff6e6), hex(0xffefd2), hex(0xc2d6e8), hex(0xa8c0e0)],
  sunI:      [1.00, 0.86, 0.50, 0.30],
  sunEl:     [0.500, 0.360, 0.140, -0.020],   // ≈٣٠° → تحت الأفق قليلًا
  // الماء: بحريّ ساطع → أطلسيّ عميق → هاوية
  // القاع ليس أسودَ: «الغموضُ من الغلاف الجوّي لا من انعدام الرؤية».
  deep:      [hex(0x0a3a63), hex(0x072a4c), hex(0x07293f), hex(0x0a2438)],
  shallow:   [hex(0x2f8fc8), hex(0x1c6494), hex(0x14587f), hex(0x17527e)],
  sss:       [hex(0x8fdcef), hex(0x5aaed0), hex(0x2f6a92), hex(0x1a4468)],
  // الضباب — لونان: نحو الشمس وبعيدًا عنها (منظور جوّي اتجاهي)
  fog:       [hex(0xbcd8ec), hex(0x8bb0cc), hex(0x35577a), hex(0x102338)],
  fogSun:    [hex(0xeaf4fc), hex(0xd8e8f4), hex(0x6f92b4), hex(0x22405f)],
  fogRho:    [0.0016, 0.0034, 0.0072, 0.0130],
  // أرضية الإضاءة — لا يهبط المشهد تحتها أبدًا
  ambSky:    [hex(0xcfe4f6), hex(0xa8c6e0), hex(0x51739a), hex(0x2b4a68)],
  ambSea:    [hex(0x2f7aa8), hex(0x236089), hex(0x143552), hex(0x0b2038)],
  ambI:      [1.05, 1.00, 0.95, 0.98],
  // سحبٌ بيضاء ناعمة صباحًا
  cloudLit:  [hex(0xffffff), hex(0xf2f7fb), hex(0x7d9cbc), hex(0x33506f)],
  cloudDark: [hex(0xb9cfe2), hex(0x94b0c8), hex(0x3c5878), hex(0x182c46)],
  cloudA:    [0.50, 0.58, 0.60, 0.34],
  rayI:      [0.34, 0.42, 0.22, 0.0],   // شمسٌ عالية = أشعةٌ خافتة لا مراوح غروب
};

/** يجد المقطع ويعيد نسبة الخلط داخله */
function seg(p) {
  let i = 0;
  while (i < KEYS.length - 2 && p > KEYS[i + 1]) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  return [i, (p - a) / (b - a)];
}
const lerp = (a, b, t) => a + (b - a) * t;
/** نظيرُ smoothstep في GLSL — غير موجود في JS */
function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** يكتب مباشرةً في كائنات الـuniforms المُخصَّصة سلفًا — صفر تخصيص */
function samplePalette(p, U) {
  const [i, t] = seg(p);
  const C = (k, u) => u.value.copy(PAL[k][i]).lerp(PAL[k][i + 1], t);
  const F = (k) => lerp(PAL[k][i], PAL[k][i + 1], t);

  C('zenith', U.uZenith); C('horizon', U.uHorizon); C('haze', U.uHaze);
  C('sun', U.uSunCol);
  C('deep', U.uDeep); C('shallow', U.uShallow); C('sss', U.uSSSCol);
  C('fog', U.uFogCol); C('fogSun', U.uFogSun);
  C('cloudLit', U.uCloudLit); C('cloudDark', U.uCloudDark);

  U.uSunI.value    = F('sunI');
  U.uFogRho.value  = F('fogRho');
  U.uCloudA.value  = F('cloudA');
  U.uRayI.value    = F('rayI');
  return {
    sunEl: F('sunEl'),
    ambI:  F('ambI'),
    ambSky: PAL.ambSky[i], ambSky2: PAL.ambSky[i + 1],
    ambSea: PAL.ambSea[i], ambSea2: PAL.ambSea[i + 1],
    mix: t,
  };
}

/* ============================================================
   ٤. مسارات الكاميرا والسفينة
   ============================================================ */
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/* الكاميرا تهبط ويُمال بصرُها إلى الماء — والسفينة ثابتة في مكانها.
   هذا هو الفرق بين «تركتُ السفينةَ ونزلتُ إلى العمق» و«السفينةُ أبحرت
   بعيدًا»: لو تحرّكت السفينةُ لبدت هاربةً، أما وهي ثابتةٌ وينحدر البصرُ
   عنها فاللاعبُ هو من يغادر.
   الأفقُ دائمًا عند مستوى العين، فكلما مالت الكاميرا لأسفل ارتفعت
   السفينةُ في الإطار حتى تخرج من أعلاه — ثم لا يبقى إلا الماء. */
const CAM_POS  = [V3(3.0, 10.0, 22),  V3(3.0, 7.5, 20),   V3(2.5, 5.5, 18),   V3(2.0, 5.0, 16)];
// نقطةُ النظر مُزاحةٌ يمينًا عن السفينة عمدًا: في RTL يشغل النصُّ يمينَ
// الشاشة، فتنزاح السفينةُ يسارًا وتتعاون معه بدل أن تصطدم به.
/* زوايا الميل محسوبةٌ لا مُخمَّنة: ٣° · ١٠° · ٢٠° · ٣٠°
   يتزايد الميلُ باطّراد، والأفقُ دائمًا عند مستوى العين، فترتفع السفينةُ
   في الإطار حتى تخرج من أعلاه — ثم لا يبقى إلا الماءُ يغمق حتى الهاوية. */
const CAM_LOOK = [V3(-4.0, 7.0, -34), V3(0.0, 2.2, -10), V3(0.0, -5.4, -12), V3(-1.0, -12.3, -14)];
const CAM_FOV  = [50, 48, 45, 42];

// السفينة ثابتة تمامًا — لا منحنى ولا سفر. انحرافٌ شبه ثابت لعرض ثلاثة أرباع.
const SHIP_AT  = V3(-7, 0, -25);
const SHIP_YAW = [-0.95, -0.93, -0.90, -0.88];

const camCurve  = new THREE.CatmullRomCurve3(CAM_POS,  false, 'centripetal', 0.5);
const lookCurve = new THREE.CatmullRomCurve3(CAM_LOOK, false, 'centripetal', 0.5);

/** استيفاء خطّي على المفاتيح الأربعة لقيمة عددية */
function keyed(arr, p) {
  const [i, t] = seg(p);
  return lerp(arr[i], arr[i + 1], t);
}

/* ============================================================
   ٥. مكتبات GLSL مشتركة
   ============================================================ */

// ضجيج قائم على hash صحيح — لا fract(sin()) (يُحزّم على Adreno/Mali)
const NOISE_LIB = /* glsl */ `
  float hash11(float n){ n = fract(n*0.1031); n *= n+33.33; n *= n+n; return fract(n); }
  float hash21(vec2 q){
    vec3 p3 = fract(vec3(q.xyx)*0.1031);
    p3 += dot(p3, p3.yzx+33.33);
    return fract((p3.x+p3.y)*p3.z);
  }
  float vnoise2(vec2 x){
    vec2 i = floor(x), f = fract(x);
    f = f*f*(3.0-2.0*f);
    float a = hash21(i), b = hash21(i+vec2(1,0));
    float c = hash21(i+vec2(0,1)), d = hash21(i+vec2(1,1));
    return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
  }
  float fbm1(vec2 x){ return vnoise2(x); }
  float fbm3(vec2 x){
    float s = 0.0, a = 0.5;
    for(int i=0;i<3;i++){ s += a*vnoise2(x); x *= 2.03; a *= 0.5; }
    return s;
  }
`;

// منظور جوّي اتجاهي: الضباب نحو الشمس كهرمانيّ وبعيدًا عنها بارد.
// هذا الفرق هو معظم معنى كلمة «غلاف جوّي» — و scene.fog لا يستطيعه (لونٌ واحد).
// ملاحظة: uSunDir و uSunI تُعلَنان مرةً واحدة في الشيدر المستضيف قبل
// إدراج هذه المكتبة — إعلانُهما هنا أيضًا خطأُ تصريفٍ (تعريف مكرَّر).
const FOG_LIB = /* glsl */ `
  uniform vec3  uFogCol;
  uniform vec3  uFogSun;
  uniform float uFogRho;
  vec3 applyFog(vec3 col, float dist, vec3 V){
    float f = 1.0 - exp(-pow(uFogRho*dist, 2.0));
    float s = pow(max(dot(V, uSunDir), 0.0), 4.0);
    return mix(col, mix(uFogCol, uFogSun, s*uSunI), f);
  }
`;

// دالة السماء — تُدرَج نصًّا في شيدر السماء وشيدر البحر معًا، فيكون
// انعكاسُ الماء هو السماءَ نفسَها حرفيًّا. لا شيء آخر يجعل الماء واقعيًّا
// بهذا الرخص. مستويان لتفادي مضاعفة الكلفة على كل بكسل ماء.
const SKY_LIB = /* glsl */ `
  uniform vec3  uZenith;
  uniform vec3  uHorizon;
  uniform vec3  uHaze;
  uniform vec3  uSunCol;
  uniform vec3  uCloudLit;
  uniform vec3  uCloudDark;
  uniform float uCloudA;
  uniform float uRayI;
  uniform float uTime;
  uniform vec2  uCloudPar;

  vec3 skyBase(vec3 d){
    float h = clamp(d.y*1.35 + 0.06, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.48));
    // شريط الضباب ضيّق: لو اتّسع صارت السماءُ كلُّها بلونٍ واحد دافئ،
    // ولانعكس ذلك على الماء فغسله. الدفءُ يتركّز حول الشمس لا في كل مكان.
    col = mix(uHaze, col, smoothstep(-0.05, 0.10, d.y));
    // بعيدًا عن الشمس تبرد السماء — هذا ما يفصل الغلافَ الجوّي عن الطلاء
    float away = 1.0 - clamp(dot(normalize(vec3(d.x,0.0,d.z)),
                                 normalize(vec3(uSunDir.x,0.0,uSunDir.z)))*0.5+0.5, 0.0, 1.0);
    col = mix(col, col * vec3(0.72, 0.84, 1.06), away * 0.55);
    float mu = dot(d, uSunDir);
    // هالة متعددة الفصوص (شبه Mie) + قرص. قيم HDR — ACES يتكفّل بالتدحرج.
    float aur = pow(max(mu,0.0),900.0)*0.42
              + pow(max(mu,0.0), 90.0)*0.14
              + pow(max(mu,0.0), 14.0)*0.030;
    float disc = smoothstep(0.99965, 0.99985, mu);
    col += uSunCol * (disc*4.5 + aur*1.5) * uSunI;
    col += uSunCol * 0.05 * pow(max(mu,0.0),3.0) * (1.0-clamp(d.y,0.0,1.0)) * uSunI;
    return col;
  }

  vec3 skyFull(vec3 d){
    vec3 col = skyBase(d);
    float mu = dot(d, uSunDir);

    // أشرطة سحب: إسقاط اتجاه النظر على مستوٍ مرتفع، مع سحق رأسيّ
    // للإحداثي فتصير أشرطةً لا بقعًا.
    float t = 900.0 / max(d.y, 0.045);
    vec2 cuv = d.xz * t * 0.0012
             + vec2(uTime*0.0016, uTime*0.0007)
             + uCloudPar;
    float n = fbm3(cuv * vec2(1.0, 3.4));
    float cov = smoothstep(0.44, 0.72, n) * smoothstep(0.02, 0.10, d.y) * uCloudA;
    // حافة السحابة المواجهة للشمس تتوهّج كهرمانيًّا — هذه علامة الساعة الذهبية
    vec3 cc = mix(uCloudDark, uCloudLit, pow(clamp(mu*0.5+0.5,0.0,1.0), 2.0));
    col = mix(col, cc, cov);

    // أشعة الشمس: تعديل زاويّ في أساسٍ ثابت حول محور الشمس، مبوَّبٌ
    // بغطاء السحب فتبدو منبعثةً بين الأشرطة. بلا أي مسار postprocessing.
    vec3 sT = normalize(cross(uSunDir, vec3(0.0,1.0,0.0)));
    vec3 sB = cross(sT, uSunDir);
    vec2 q = vec2(dot(d,sT), dot(d,sB));
    float ang = atan(q.y, q.x);
    float rad = length(q);
    float rays = 0.5 + 0.5*sin(ang*9.0 + uTime*0.035)
                     + 0.35*sin(ang*17.0 - uTime*0.021)
                     + 0.22*sin(ang*29.0 + uTime*0.013);
    rays = clamp(rays*0.24, 0.0, 1.0);
    float fall = exp(-rad*3.2) * smoothstep(0.34, 0.02, rad);
    col += uSunCol * rays * fall * uRayI * (1.0 - cov*0.85) * uSunI;
    return col;
  }
`;

/* ============================================================
   ٦. شيدر السماء
   ============================================================ */
const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main(){
    // اتجاهٌ في فضاء العالم لا في فضاء الكرة: الكرة ابنةُ الكاميرا فتدور
    // معها، ولو مرّرنا الموضعَ الخام لدارت الشمسُ مع نظر المستخدم.
    vDir = (modelMatrix * vec4(position, 0.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vDir;
  ${NOISE_LIB}
  uniform vec3 uSunDir; uniform float uSunI;
  ${SKY_LIB}
  void main(){
    gl_FragColor = vec4(skyFull(normalize(vDir)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/* ============================================================
   ٧. شيدر البحر
   ============================================================ */
const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSea;      // مُعامل الرياح على انحدار الموج
  varying vec3  vWorld;
  varying float vHeight;
  varying vec3  vN;
  varying float vDist;

  vec3 gerstner(vec4 w, vec3 p, inout vec3 tg, inout vec3 bn, float amp){
    float steep = w.z * amp;
    float k = 6.283185 / w.w;
    float c = sqrt(9.8 / k);
    vec2  d = normalize(w.xy);
    float f = k * (dot(d, p.xz) - c * uTime);
    float a = steep / k;
    tg += vec3(-d.x*d.x*(steep*sin(f)),  d.x*(steep*cos(f)), -d.x*d.y*(steep*sin(f)));
    bn += vec3(-d.x*d.y*(steep*sin(f)),  d.y*(steep*cos(f)), -d.y*d.y*(steep*sin(f)));
    return vec3(d.x*(a*cos(f)), a*sin(f), d.y*(a*cos(f)));
  }

  void main(){
    vec3 p = position;
    vec4 wp0 = modelMatrix * vec4(p, 1.0);
    float dist = length(cameraPosition - wp0.xyz);
    // تلاشي المستوى: الموجات القصيرة تُطفأ بعيدًا كي لا يغلي الأفق
    float lod = 1.0 - smoothstep(160.0, 420.0, dist);

    vec3 tg = vec3(1.0,0.0,0.0), bn = vec3(0.0,0.0,1.0), off = vec3(0.0);
    off += gerstner(vec4( 1.00,  0.35, 0.16, 48.0), wp0.xyz, tg, bn, uSea);
    off += gerstner(vec4(-0.70,  0.90, 0.14, 29.0), wp0.xyz, tg, bn, uSea);
    off += gerstner(vec4( 0.45, -1.00, 0.11, 17.0), wp0.xyz, tg, bn, uSea*lod);
    off += gerstner(vec4(-1.00, -0.25, 0.08,  9.5), wp0.xyz, tg, bn, uSea*lod);

    vec4 wp = wp0 + vec4(off, 0.0);
    vWorld  = wp.xyz;
    vHeight = off.y;
    vN      = normalize(cross(bn, tg));
    vDist   = dist;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  precision highp float;
  varying vec3  vWorld;
  varying float vHeight;
  varying vec3  vN;
  varying float vDist;
  uniform vec3  uCamPos;
  uniform vec3  uDeep;
  uniform vec3  uShallow;
  uniform vec3  uSSSCol;
  uniform float uSea;
  uniform float uSSS;
  uniform float uChop;
  uniform float uP;
  uniform float uGlitter;   // يُطفأ في المستويات الدنيا
  uniform float uDbg;
  ${NOISE_LIB}
  uniform vec3 uSunDir; uniform float uSunI;
  ${SKY_LIB}
  ${FOG_LIB}

  void main(){
    vec3 V = normalize(uCamPos - vWorld);

    // تموّج عالي التردد كاضطرابٍ للمُتّجه الناظم لا كهندسة.
    // مقياس UV غير متماثل (0.9, 3.1) يُطيل التموّجات فيُطيل مسارَ اللمعان.
    vec2 cu = vWorld.xz * vec2(0.9, 3.1) + uTime * vec2(0.11, -0.37);
    vec2 g = vec2(fbm1(cu + vec2(0.07,0.0)) - fbm1(cu - vec2(0.07,0.0)),
                  fbm1(cu + vec2(0.0,0.07)) - fbm1(cu - vec2(0.0,0.07)));
    // 0.22: الاضطراب الخام كان يُميل الناظمَ كثيرًا فيُقرأ كلُّ بكسلٍ
    // «قمّةً حادّة»، فينطلق التشتّتُ تحت السطح في كل مكان ويصبغ البحر برتقاليًّا.
    vec3 N = normalize(vN + vec3(g.x, 0.0, g.y) * uChop * 0.22
                       * (1.0 - smoothstep(20.0, 200.0, vDist)));

    // (١) جسم الماء
    float dm = clamp(vHeight * 0.22 / max(uSea,0.2) + 0.45, 0.0, 1.0);
    vec3 col = mix(uDeep, uShallow, dm);

    // (٢) انعكاس فرينل — نفس دالة السماء.
    // مقيَّدٌ عند 0.62: بكاميرا منخفضة فوق البحر تكون أغلبُ البكسلات عند
    // زوايا حادّة فيقارب فرينلُ الواحد، فيبتلع الانعكاسُ لونَ الماء كلَّه
    // ويصير المشهد صحراءَ غروب. الماء الحقيقي يمتصّ، فيبقى له جسدٌ دائمًا.
    float F = min(0.02 + 0.98 * pow(1.0 - max(dot(N,V),0.0), 5.0), 0.62);
    vec3 R = reflect(-V, N);
    // الانعكاس مصبوغٌ بجسم الماء ومُخفَّض التشبّع قليلًا — لا مرآة مثالية
    vec3 refl = skyBase(R) * mix(vec3(1.0), uShallow * 3.0, 0.30);
    col = mix(col, refl, F);

    // (٣) لمعان الشمس + مسار البريق
    float az = clamp(dot(normalize(vec3(V.x,0.0,V.z)),
                         normalize(vec3(uSunDir.x,0.0,uSunDir.z))), 0.0, 1.0);
    float path = smoothstep(-0.05, 0.25, az);
    col += uSunCol * pow(max(dot(R,uSunDir),0.0), 220.0) * 6.0 * path * uSunI;
    float sp = pow(max(dot(R,uSunDir),0.0), 1400.0)
             * step(0.92, hash21(floor(vWorld.xz*3.7) + floor(uTime*4.0)));
    col += uSunCol * sp * 12.0 * path * uSunI * uGlitter;

    // (٤) تشتّت تحت السطح على القمم العليا وحدها — هذا ما يجعل الموجة ماءً
    // لا بلاستيكًا مرسومًا. مُقيَّدٌ بشدّة: إن عمّ صبغ البحرَ كلَّه.
    float lift = smoothstep(0.45, 1.0, vHeight / max(uSea*1.5, 0.3));
    float back = pow(clamp(dot(V, -uSunDir), 0.0, 1.0), 4.0);
    float steep = smoothstep(0.06, 0.30, 1.0 - N.y);
    col += uSSSCol * (lift * steep * back) * uSSS * uSunI * 0.9;

    // (٥) رغوة — عتباتها تتبع الرياح فلا تظهر إلا حين يخشن البحر
    float fm = smoothstep(uSea*1.35, uSea*2.05, vHeight) * (0.55 + 0.45*fbm1(vWorld.xz*0.5));
    col = mix(col, mix(uFogCol, vec3(0.72,0.80,0.86), 0.55), fm*0.7);

    // (٦) تعتيم العمق ثم الضباب — 0.80: القاع يبقى مقروءًا تمامًا
    col *= mix(1.0, 0.80, uP);
    col = applyFog(col, vDist, V);

    // تشخيص: ?dbg=N من الطرفية يعزل حدًّا واحدًا لتتبّع مصدر أي غسلٍ لوني
    if (uDbg > 0.5) {
      if (uDbg < 1.5)      col = mix(uDeep, uShallow, dm);
      else if (uDbg < 2.5) col = vec3(F);
      else if (uDbg < 3.5) col = refl * F;
      else if (uDbg < 4.5) col = uSSSCol * (lift*steep*back) * uSSS * uSunI;
      else if (uDbg < 5.5) col = vec3(fm);
      else                 col = vec3(1.0 - exp(-pow(uFogRho*vDist, 2.0)));
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/* ============================================================
   ٨. شبكة البحر القطبية الأسّية
   كثافة الرؤوس حيث تُرى، وأفقٌ مستدير لا مربّع، بنصف مثلثات المستوي.
   ============================================================ */
function buildOceanGeometry(rings, segs, r0, rMax) {
  const pos = new Float32Array(rings * segs * 3);
  const idx = [];
  const ratio = Math.pow(rMax / r0, 1 / (rings - 1));
  let r = r0, o = 0;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      pos[o++] = Math.cos(a) * r;
      pos[o++] = 0;
      pos[o++] = Math.sin(a) * r;
    }
    r *= ratio;
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const jn = (j + 1) % segs;
      const a = i * segs + j, b = i * segs + jn;
      const c = (i + 1) * segs + j, d = (i + 1) * segs + jn;
      // اللفّ عكس عقارب الساعة منظورًا من أعلى: بالترتيب المعكوس تُقصّ
      // المثلثاتُ كلُّها (back-face culling) فلا يظهر من البحر إلا شريطٌ
      // رفيع عند الأفق حيث تُميل الموجاتُ بعضَها فينقلب لفُّه.
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  geo.boundingSphere.radius = rMax * 1.2;
  return geo;
}

/* ============================================================
   ٨ب. سفينة القراصنة — بمقياس حقيقي (طول ١٧م)
   كل التفاصيل الخشبية من تصحيحٍ لشيدر واحد بصفر مثلثات إضافية.
   ============================================================ */

/** يُلحِم الهيكل من ١٣ مقطعًا عرضيًا. ارتفاع السطح فورًا ومؤخّرًا (sheer)
 *  ومؤخّرة مرتفعة هو وحده الفرق بين «غليون» و«قارب تجديف». */
function buildHull() {
  const STA = 13, HALF = 9;           // مقاطع طولية × نقاط نصف المقطع
  const L = 8.5;                       // نصف الطول
  const pos = [], idx = [];
  for (let s = 0; s < STA; s++) {
    const u = s / (STA - 1);
    const z = -L + u * 2 * L;
    const tz = Math.abs(z) / L;
    const beam = 2.3 * (1 - Math.pow(tz, 2.3) * 0.86);      // نصف العرض
    const sheer = 0.30 * tz * tz;                            // السطح يرتفع طرفًا
    const quarter = z > 2.2 ? (z - 2.2) / (L - 2.2) * 1.5 : 0; // مؤخّرة مرتفعة
    const deckY = 1.55 + sheer + quarter;
    const keelY = -1.45 + tz * tz * 1.05;                    // القاع يرتفع طرفًا
    for (let h = 0; h < HALF * 2; h++) {
      // مقطعٌ عرضيّ نصف بيضويّ: مسطّحٌ عند الطفافة ومنحنٍ نحو العارضة
      const t = h / (HALF * 2 - 1);
      const ang = -Math.PI / 2 + t * Math.PI;                // -90° → +90°
      const w = Math.sin(ang) * beam;
      const yy = Math.cos(ang);
      const y = keelY + (deckY - keelY) * (1 - Math.pow(Math.abs(yy), 1.55));
      pos.push(w, y, z);
    }
  }
  const R = HALF * 2;
  for (let s = 0; s < STA - 1; s++) {
    for (let h = 0; h < R - 1; h++) {
      const a = s * R + h, b = a + 1, c = a + R, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** تصحيح الشيدر: ألواح، تعتيقٌ عشوائي، بلل خطّ الماء، وظلٌّ ذاتيّ مُزيَّف.
 *  خرائط الظلال غير مجدية هنا: البحر شيدرٌ مخصّص لا يستقبلها، فالظلّ
 *  سيقع على لا شيء. الظلّ الذاتي داخل الخامة أرخص ويؤدي الغرض. */
function patchPlanks(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj;
        float hs(float n){ n = fract(n*0.1031); n *= n+33.33; n *= n+n; return fract(n); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float pl   = fract(vObj.y * 3.1);
        float seam = smoothstep(0.0,0.045,pl) * smoothstep(1.0,0.955,pl);
        float id   = floor(vObj.y*3.1) + floor(vObj.z*0.35)*7.0;
        float jit  = hs(id);
        diffuseColor.rgb *= (0.84 + 0.28*jit) * (0.62 + 0.38*seam);
        float wet = smoothstep(0.55, 0.15, vObj.y);
        diffuseColor.rgb *= mix(1.0, 0.5, wet);
        diffuseColor.rgb *= mix(0.42, 1.0, smoothstep(-1.2, 1.4, vObj.y));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float pl2 = floor(vObj.y*3.1) + floor(vObj.z*0.35)*7.0;
        roughnessFactor = mix(0.70, 0.95, hs(pl2));
        roughnessFactor = mix(roughnessFactor, 0.22, smoothstep(0.55, 0.15, vObj.y));`);
  };
  return mat;
}

const SAIL_VERT_HEAD = /* glsl */ `
  uniform float uT; uniform float uWind;
  varying float vBillow;
`;
const SAIL_VERT_BODY = /* glsl */ `
  float u = uv.x*2.0 - 1.0, v = uv.y;
  float b = (1.0 - u*u) * (0.30 + 0.70*v) * (0.35 + uWind*1.5);
  b += 0.05 * sin(u*7.0 + v*3.0 + uT*1.4) * uWind;
  transformed.z += b;
  transformed.y -= 0.14 * (1.0 - u*u);
  vBillow = b;
`;

/** شراعٌ أسود منتفخ بالرياح، وحوافُّه تُضيء حين تكون الشمسُ خلفه */
function makeSail(w, h, U) {
  const g = new THREE.PlaneGeometry(w, h, 10, 7);
  // شراعٌ داكن لكنه ليس أسودَ خالصًا: يبقى «أشرعةً سوداء» بصريًّا وتُقرأ
  // فيه الطيّاتُ والانتفاخُ بدل أن يصير مستطيلًا مصمتًا.
  const m = new THREE.MeshStandardMaterial({
    color: 0x39404d, roughness: 1.0, metalness: 0.0, side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = U.uTime;
    sh.uniforms.uWind = U.uWind;
    sh.uniforms.uSunDir2 = U.uSunDir;
    sh.uniforms.uSunCol2 = U.uSunCol;
    sh.uniforms.uSunI2 = U.uSunI;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + SAIL_VERT_HEAD)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SAIL_VERT_BODY);
    // نفاذيةُ القماش: ما يبيع «قماشًا» فورًا عند الساعة الذهبية
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDir2; uniform vec3 uSunCol2; uniform float uSunI2;
        varying float vBillow;`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 Vv = normalize(vViewPosition);
          float back = pow(max(dot(-Vv, -uSunDir2), 0.0), 2.0);
          float thin = pow(1.0 - abs(dot(normalize(normal), Vv)), 2.5);
          outgoingLight += uSunCol2 * back * thin * 0.55 * uSunI2;
        }
        #include <opaque_fragment>`);
  };
  return new THREE.Mesh(g, m);
}

function buildShip(U) {
  const ship = new THREE.Group();
  const sails = [];

  // ألوانٌ مرفوعة لنهارٍ حقيقي: خشبٌ بنيّ دافئ يُقرأ، لا سيلويت أسود.
  const wood = patchPlanks(new THREE.MeshStandardMaterial({
    color: 0x8a6844, roughness: 0.82, metalness: 0.0, side: THREE.DoubleSide,
  }));
  const dark = new THREE.MeshStandardMaterial({ color: 0x5c452e, roughness: 0.88 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.5, metalness: 0.75 });

  // الهيكل
  ship.add(new THREE.Mesh(buildHull(), wood));

  // السطح + حاجزان جانبيان
  const deck = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.14, 15.5), dark);
  deck.position.y = 1.6;
  ship.add(deck);
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 15.0), dark);
    rail.position.set(sx * 2.15, 1.95, 0);
    ship.add(rail);
  }

  // صواري + صوارٍ أفقية + أشرعة سوداء
  const MASTS = [[-4.2, 12.0, 6.2], [0.3, 15.5, 7.8], [4.6, 10.5, 5.2]];
  for (const [z, h, sw] of MASTS) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.22, h, 8), dark);
    mast.position.set(0, 1.6 + h / 2, z);
    ship.add(mast);

    for (let k = 0; k < 2; k++) {
      const yy = 1.6 + h * (k ? 0.86 : 0.52);
      const ww = sw * (k ? 0.66 : 1.0);
      const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, ww * 1.06, 6), dark);
      yard.rotation.z = Math.PI / 2;
      yard.position.set(0, yy, z);
      ship.add(yard);

      const sh = h * (k ? 0.20 : 0.30);
      const sail = makeSail(ww, sh, U);
      sail.position.set(0, yy - sh / 2, z);
      ship.add(sail);
      sails.push(sail);
    }
  }

  // بيت المؤخّرة + دفّة
  const castle = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.7, 3.4), wood);
  castle.position.set(0, 2.5, 6.0);
  ship.add(castle);

  // ذراع المقدّم (bowsprit)
  const bow = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 6.0, 6), dark);
  bow.rotation.x = Math.PI / 2 - 0.38;
  bow.position.set(0, 2.3, -10.2);
  ship.add(bow);

  // الحبال: أنابيب رفيعة — هي الحبال التي «تُقرأ» فعلًا
  const ropeMat = new THREE.MeshBasicMaterial({ color: 0x0e0c0a });
  const ropes = [
    [[0, 17.0, 0.3], [0, 3.2, -12.4]],   // حبل المقدّم
    [[0, 17.0, 0.3], [0, 2.6, 7.4]],     // حبل المؤخّرة
    [[0, 13.5, -4.2], [2.1, 2.0, -1.0]],
    [[0, 13.5, -4.2], [-2.1, 2.0, -1.0]],
    [[0, 17.0, 0.3], [2.1, 2.0, 3.4]],
    [[0, 17.0, 0.3], [-2.1, 2.0, 3.4]],
    [[0, 12.0, 4.6], [2.1, 2.0, 7.0]],
    [[0, 12.0, 4.6], [-2.1, 2.0, 7.0]],
  ];
  for (const [a, b] of ropes) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(...a),
      new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.35, (a[2] + b[2]) / 2),
      new THREE.Vector3(...b),
    ]);
    ship.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.035, 4, false), ropeMat));
  }

  // المدافع: هندسةٌ واحدة بعشر نسخ = رسمةٌ واحدة
  const barrel = new THREE.CylinderGeometry(0.16, 0.21, 1.5, 8);
  barrel.rotateZ(Math.PI / 2);
  const cannons = new THREE.InstancedMesh(barrel, iron, 10);
  const m4 = new THREE.Matrix4();
  let ci = 0;
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      m4.makeTranslation(sx * 2.35, 1.05, -5.0 + i * 2.5);
      cannons.setMatrixAt(ci++, m4);
    }
  }
  cannons.instanceMatrix.needsUpdate = true;
  ship.add(cannons);

  // الراية السوداء — بلا شعار. جمجمةٌ إجرائية تُقرأ لطخةً وتفضح المشروع.
  const flagGeo = new THREE.PlaneGeometry(2.6, 1.6, 14, 8);
  const flagMat = new THREE.MeshStandardMaterial({
    color: 0x0d0e12, roughness: 1, side: THREE.DoubleSide,
  });
  flagMat.onBeforeCompile = (sh) => {
    sh.uniforms.uT = U.uTime; sh.uniforms.uWind = U.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n uniform float uT; uniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float fu = uv.x;
        transformed.z += (0.22*sin(fu*6.0 - uT*4.0) + 0.09*sin(fu*11.0 - uT*6.3)) * fu * (0.4+uWind);
        transformed.y += 0.05*sin(fu*5.0 - uT*3.4) * fu;`);
  };
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.position.set(1.35, 16.4, 0.3);
  ship.add(flag);

  // الفوانيس — تصير الضوءَ الرئيسي في نهاية الرحلة
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  const lampGeo = new THREE.SphereGeometry(0.17, 8, 6);
  const lamps = [];
  for (const [lx, ly, lz] of [[0, 3.6, 7.3], [-1.9, 2.3, -6.0], [1.9, 2.3, -6.0]]) {
    const bulb = new THREE.Mesh(lampGeo, lampMat);
    bulb.position.set(lx, ly, lz);
    ship.add(bulb);
    lamps.push(bulb);
  }
  const lantern = new THREE.PointLight(0xffc98a, 8, 30, 2);
  lantern.position.set(0, 3.6, 7.3);
  ship.add(lantern);

  ship.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  return { group: ship, sails, lamps, lantern, flagMat };
}

/* ============================================================
   ٩. مستويات الجودة
   ============================================================ */
const TIERS = [
  { dpr: 0.85, rings: 64,  segs: 48, chop: 0.0, glitter: 0, sss: 0.35, sky: 'base' },
  { dpr: 1.00, rings: 88,  segs: 64, chop: 0.5, glitter: 0, sss: 0.65, sky: 'full' },
  { dpr: 1.25, rings: 108, segs: 80, chop: 0.8, glitter: 1, sss: 0.85, sky: 'full' },
  { dpr: 1.50, rings: 128, segs: 96, chop: 1.0, glitter: 1, sss: 1.00, sky: 'full' },
];

/** تخمين مبدئي من قدرات الجهاز قبل أن يتكلّم مسبار الإطارات */
function guessTier(gl) {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const coarse = matchMedia('(pointer: coarse)').matches;
  let t = 3;
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '').toLowerCase();
    if (/(adreno|mali|powervr|apple a\d)/.test(r)) t = 1;
    else if (/(intel|uhd|iris)/.test(r)) t = 2;
  } catch (_) { /* بعض المتصفحات تحجب السلسلة — نعتمد على البقية */ }
  if (coarse) t = Math.min(t, 1);
  if (cores <= 4 || mem <= 4) t = Math.min(t, 1);
  if (cores <= 2 || mem <= 2) t = 0;
  return t;
}

/* ============================================================
   ١٠. نقطة الدخول
   ============================================================ */
export function initStorm(canvas, opts = {}) {
  const reduced = opts.reducedMotion === true;
  const debugP = typeof opts.debugP === 'number' && !Number.isNaN(opts.debugP)
    ? Math.min(1, Math.max(0, opts.debugP)) : null;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, alpha: false, powerPreference: 'high-performance',
    });
  } catch (err) {
    console.warn('[voyage] تعذّر إنشاء سياق WebGL:', err);
    return null;
  }

  // تعيين النغمة داخل الشيدر (لا كمسار): هو ما يسمح لقرص الشمس واللمعان
  // وعيون الكراكن بحمل قيم فوق 1.0 وتتدحرج إلى نواةٍ ملوّنة ناعمة بدل
  // أن تُقصّ إلى أبيضَ مسطّح. توهّجٌ بمظهر البلوم بصفر مسارات.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const gl = renderer.getContext();
  let tier = opts.quality === 'auto' || opts.quality == null
    ? guessTier(gl) : Math.min(3, Math.max(0, opts.quality | 0));
  let T = TIERS[tier];

  renderer.setPixelRatio(Math.min(devicePixelRatio, T.dpr));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, 1, 0.5, 900);

  /* --- الـuniforms المشتركة: كائنٌ واحد يُنشر مرجعُه على كل الخامات،
         فكتابةٌ واحدة لكل إطار تُحدّث كل المواد. --- */
  const U = {
    uTime:     { value: 0 },
    uP:        { value: 0 },
    uCamPos:   { value: new THREE.Vector3() },
    uSunDir:   { value: new THREE.Vector3(-0.34, 0.055, -0.94).normalize() },
    uSunCol:   { value: new THREE.Color() },
    uSunI:     { value: 1 },
    uZenith:   { value: new THREE.Color() },
    uHorizon:  { value: new THREE.Color() },
    uHaze:     { value: new THREE.Color() },
    uCloudLit: { value: new THREE.Color() },
    uCloudDark:{ value: new THREE.Color() },
    uCloudA:   { value: 0.6 },
    uCloudPar: { value: new THREE.Vector2() },
    uRayI:     { value: 1 },
    uDeep:     { value: new THREE.Color() },
    uShallow:  { value: new THREE.Color() },
    uSSSCol:   { value: new THREE.Color() },
    uFogCol:   { value: new THREE.Color() },
    uFogSun:   { value: new THREE.Color() },
    uFogRho:   { value: 0.0022 },
    uSea:      { value: 1 },
    uSSS:      { value: 1 },
    uChop:     { value: 1 },
    uGlitter:  { value: 1 },
    uDbg:      { value: 0 },
    uWind:     { value: 0.15 },
  };

  /* --- السماء: كرة مُثبَّتة على الكاميرا، خارج اختبار العمق تمامًا،
         فيبقى camera.far صغيرًا ودقّةُ العمق غير متأثرة بنصف قطرها. --- */
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(100, 32, 20),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: U,
      side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
    })
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  camera.add(sky);
  scene.add(camera);

  /* --- البحر --- */
  let oceanGeo = buildOceanGeometry(T.rings, T.segs, 0.6, 520);
  const oceanMat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG, uniforms: U, fog: false,
  });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.frustumCulled = false;
  scene.add(ocean);

  /* --- الإضاءة ---
     ضوءُ سماءٍ نصفُ كرويّ للارتداد (بدونه يموت الجانبُ المظلل تمامًا)،
     شمسٌ اتجاهية، وضوءُ ملءٍ خافتٌ من الجانب المقابل يكشف تفاصيلَ
     الخشب والحبال والمدافع في وجه السفينة المظلّل. */
  const hemi = new THREE.HemisphereLight(0xcfe4f6, 0x2f7aa8, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff6e6, 2.2);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbcd8ec, 0.55);
  scene.add(fill);

  /* --- المجموعات (لكلٍّ مُضاعِفُ منظرٍ متوازٍ مختلف) --- */
  const gShip = new THREE.Group();   scene.add(gShip);

  const SHIP = buildShip(U);
  gShip.add(SHIP.group);

  // نوابض مخمَّدة: الهيكل يتأخّر عن الماء بدل أن يتتبّعه — هذا وحده
  // الفرق بين قاربِ لعبةٍ وغليونِ ألفِ طنّ.
  const spr = { pitch: 0, pitchV: 0, roll: 0, rollV: 0, heave: 0, heaveV: 0 };
  const OMEGA = 2.2, ZETA = 0.55;
  function spring(cur, vel, target, dt) {
    const a = OMEGA * OMEGA * (target - cur) - 2 * ZETA * OMEGA * vel;
    vel += a * dt;
    return [cur + vel * dt, vel];
  }

  /* ============================================================
     الحلقة
     ============================================================ */
  const TMP = {
    camPos: new THREE.Vector3(), look: new THREE.Vector3(),
    right: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3(),
    ship: new THREE.Vector3(),
    c1: new THREE.Color(), c2: new THREE.Color(),
  };

  let pTarget = debugP ?? 0, pCur = debugP ?? 0;
  let elapsed = reduced ? 41.7 : 0;      // زمنٌ مجمَّد عند الحركة المخفضة
  let lastT = performance.now();
  let rafId = 0, running = false, dirty = true;
  let mx = 0, my = 0, mxT = 0, myT = 0;

  // حاكم الجودة
  const FRAMES = [];
  let sinceSwitch = 0, retreated = false;

  function applyTier(n) {
    n = Math.min(3, Math.max(0, n));
    if (n === tier) return;
    tier = n; T = TIERS[tier];
    renderer.setPixelRatio(Math.min(devicePixelRatio, T.dpr));
    resize();
    // إعادةُ بناء شبكة البحر تغيير هندسة — يحدث مرةً واحدة وبعيدًا عن
    // إعادة تصريف الشيدر (وهي ما يُسبّب التجمّد المرئي).
    const g = buildOceanGeometry(T.rings, T.segs, 0.6, 520);
    ocean.geometry.dispose();
    ocean.geometry = g;
    U.uChop.value = T.chop;
    U.uGlitter.value = T.glitter;
    U.uSSS.value = T.sss;
    console.info('[voyage] مستوى الجودة →', tier);
  }
  U.uChop.value = T.chop; U.uGlitter.value = T.glitter; U.uSSS.value = T.sss;

  function governor(ms) {
    if (retreated || debugP !== null) return;
    FRAMES.push(ms);
    if (FRAMES.length > 90) FRAMES.shift();
    if (FRAMES.length < 90 || sinceSwitch > 0) { sinceSwitch--; return; }
    const sorted = FRAMES.slice().sort((a, b) => a - b);
    const med = sorted[45];
    if (med > 19) {
      if (tier > 0) { applyTier(tier - 1); sinceSwitch = 120; FRAMES.length = 0; }
      else if (med > 22) {
        retreated = true;
        stop();
        opts.onRetreat?.();
      }
    } else if (med < 13 && tier < 3) {
      applyTier(tier + 1); sinceSwitch = 480; FRAMES.length = 0;
    }
  }

  function onPointer(e) {
    if (reduced || matchMedia('(pointer: coarse)').matches) return;
    const t = e.touches ? e.touches[0] : e;
    if (!t) return;
    mxT = (t.clientX / innerWidth) * 2 - 1;
    myT = (t.clientY / innerHeight) * 2 - 1;
  }
  addEventListener('pointermove', onPointer, { passive: true });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  function onVis() { document.hidden ? stop() : start(); }
  document.addEventListener('visibilitychange', onVis);

  function updateScene(dt) {
    // p مُخمَّد حرجًا: سريعٌ بما يكفي ليبدو مربوطًا بالعجلة، بطيءٌ بما
    // يكفي ألّا تقفز الكاميرا مع نقرةٍ واحدة.
    pCur += (pTarget - pCur) * (1 - Math.exp(-dt * 6.0));
    const p = debugP ?? pCur;

    const extra = samplePalette(p, U);
    U.uP.value = p;
    U.uTime.value = elapsed;

    // الرياح تقود الموج والأشرعة والراية والضباب — قيمةٌ واحدة للبيئة كلها
    const wind = windAt(p);
    U.uWind.value = wind;
    // سعةُ الموج ≈ 2.29 × uSea أمتار. المُعامل مضبوطٌ كي تبقى القممُ دون
    // ارتفاع الكاميرا في نهاية الغوص — وإلا دخلت الكاميرا داخلَ الشبكة
    // فرأت أوجهَها الخلفية المقصوصة، أي سوادًا تامًّا.
    U.uSea.value = 0.55 + wind * 0.85;

    // اتجاه الشمس/القمر — عالٍ وخلفَ الكاميرا قليلًا (Z موجب).
    // لو كانت أمامها (Z سالب) لأضاءت ظهرَ السفينة وبقيت لنا سيلويتًا أسود؛
    // ومن خلفِ المشاهد يسقط الضوءُ على وجهها فيُقرأ الخشبُ والحبالُ والمدافع.
    const el = extra.sunEl;
    U.uSunDir.value.set(lerp(0.52, 0.40, p), el, lerp(0.62, 0.74, p)).normalize();
    sun.position.copy(U.uSunDir.value).multiplyScalar(200);
    sun.color.copy(U.uSunCol.value);
    sun.intensity = 0.45 + U.uSunI.value * 1.9;
    // ضوء الملء من الجهة المقابلة أفقيًّا ومن أعلى قليلًا
    fill.position.set(-U.uSunDir.value.x * 160, 90, -U.uSunDir.value.z * 160);
    fill.color.copy(U.uFogCol.value);
    fill.intensity = 0.30 + U.uSunI.value * 0.45;

    // أرضية الإضاءة: لا يهبط المشهد تحتها أبدًا
    hemi.color.copy(TMP.c1.copy(extra.ambSky).lerp(extra.ambSky2, extra.mix));
    hemi.groundColor.copy(TMP.c2.copy(extra.ambSea).lerp(extra.ambSea2, extra.mix));
    hemi.intensity = extra.ambI;

    // منظر متوازي مُنعَّم — السرعة هي ما يجعله أنيقًا لا مبتذلًا
    const k = reduced ? 0 : (1 - Math.exp(-dt * 3.2));
    mx += (mxT - mx) * k;  my += (myT - my) * k;
    U.uCloudPar.value.set(mx * 0.010, my * 0.004);

    // الكاميرا
    camCurve.getPoint(p, TMP.camPos);
    lookCurve.getPoint(p, TMP.look);
    camera.position.copy(TMP.camPos);
    camera.position.y += waveHeight(TMP.camPos.x, TMP.camPos.z, elapsed, U.uSea.value) * 0.25;
    // حارسُ الخلوص: مهما علت الموجةُ تحت الكاميرا تبقى فوقها بمترٍ ونصف.
    // بدونه تغوص الكاميرا داخل الماء عند القمم فينطفئ المشهد لحظيًّا.
    const seaHere = waveHeight(camera.position.x, camera.position.z, elapsed, U.uSea.value);
    camera.position.y = Math.max(camera.position.y, seaHere + 1.5);
    camera.lookAt(TMP.look);
    camera.rotateY(-mx * 0.018);
    camera.rotateX(-my * 0.011);
    const fov = keyed(CAM_FOV, p);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }

    /* --- السفينة: ثابتةٌ في مكانها، تتمايل فقط على الموجة تحتها --- */
    const sx = SHIP_AT.x, sz = SHIP_AT.z;
    const S = U.uSea.value;
    const LEN = 8.0, BEAM = 2.3;
    const hC = waveHeight(sx, sz, elapsed, S);
    const tPitch = Math.atan2(waveHeight(sx, sz + LEN, elapsed, S)
                            - waveHeight(sx, sz - LEN, elapsed, S), LEN * 2);
    const tRoll  = Math.atan2(waveHeight(sx + BEAM, sz, elapsed, S)
                            - waveHeight(sx - BEAM, sz, elapsed, S), BEAM * 2);
    const dtc = Math.max(dt, 1 / 240);
    [spr.pitch, spr.pitchV] = spring(spr.pitch, spr.pitchV, tPitch, dtc);
    [spr.roll,  spr.rollV]  = spring(spr.roll,  spr.rollV,  tRoll,  dtc);
    [spr.heave, spr.heaveV] = spring(spr.heave, spr.heaveV, hC,     dtc);

    SHIP.group.position.set(sx, spr.heave - 0.85, sz);
    SHIP.group.rotation.set(spr.pitch, keyed(SHIP_YAW, p) + Math.sin(elapsed * 0.17) * 0.035 * wind,
                            spr.roll);

    // البحر يلاحق الكاميرا أفقيًّا، مُثبَّتًا على شبكة ٢ وحدة.
    // بلا التثبيت تسبح الرؤوسُ في حقل الموج العالمي فتقفز الحلقاتُ البعيدة.
    ocean.position.set(Math.round(camera.position.x / 2) * 2, 0,
                       Math.round(camera.position.z / 2) * 2);

    U.uCamPos.value.copy(camera.position);
  }

  function frame() {
    rafId = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;
    if (!reduced) elapsed += dt;

    updateScene(dt);
    const t0 = performance.now();
    renderer.render(scene, camera);
    governor(performance.now() - t0);
  }

  // عند الحركة المخفضة: لا حلقة. نرسم إطارًا واحدًا عند الطلب فقط.
  function renderOnce() {
    dirty = false;
    updateScene(0.5);
    renderer.render(scene, camera);
  }
  function requestFrame() {
    if (!dirty) { dirty = true; requestAnimationFrame(renderOnce); }
  }

  function start() {
    if (reduced) { requestFrame(); return; }
    if (rafId) return;
    running = true; lastT = performance.now();
    rafId = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  resize();
  start();

  return {
    setProgress(p) {
      pTarget = Math.min(1, Math.max(0, p));
      if (reduced) requestFrame();
    },
    setQuality(q) { applyTier(q); },
    debug(n) { U.uDbg.value = n; },
    start, stop,
    get p() { return pCur; },
    get quality() { return tier; },
    get stats() {
      const s = FRAMES.slice().sort((a, b) => a - b);
      return { tier, ms: s.length ? s[s.length >> 1] : 0, frames: FRAMES.length };
    },
    dispose() {
      stop();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      removeEventListener('pointermove', onPointer);
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material])
          .forEach((m) => m.dispose());
      });
      renderer.dispose();
    },
  };
}
