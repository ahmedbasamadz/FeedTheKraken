/* ============================================================
   Feed the Kraken — الأيقونات المشتركة
   خطٌّ واحد بسماكة 1.5 على أسلوب أيقونات الصفحة الرئيسية.
   لا إيموجي في أي واجهة، ولا طلبَ شبكة: الرموز تُحقن مرّةً واحدة.

   الاستعمال:
     <script src="/icons.js"></script>   في أول <body>
     FTKIcons.svg('anchor', 'ico')       → ترميز جاهز للحقن
     <svg class="ico"><use href="#i-anchor"/></svg>   أو مباشرةً
   ============================================================ */

window.FTKIcons = (function () {
  // كلُّ رمزٍ مسارات فقط — الحدُّ واللون يأتيان من <symbol> الموحّد أدناه
  const PATHS = {
    /* ---- الطقم الأصلي (منقولٌ حرفيًّا من لوحة الراوي) ---- */
    kraken:
      '<path d="M12 3c3.3 0 6 2.5 6 5.6 0 2-.9 3.2-1.6 4.3-.5.8-.9 1.4-.9 2.3M12 3C8.7 3 6 5.5 6 8.6c0 2 .9 3.2 1.6 4.3.5.8.9 1.4.9 2.3"/>' +
      '<path d="M9 15.2c0 2.1-.6 3.4-2.2 4.6M15 15.2c0 2.1.6 3.4 2.2 4.6M12 15v6"/>' +
      '<circle cx="9.8" cy="8.4" r="1" fill="currentColor" stroke="none"/>' +
      '<circle cx="14.2" cy="8.4" r="1" fill="currentColor" stroke="none"/>',
    compass:
      '<circle cx="12" cy="12" r="9"/><path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z"/>',
    anchor:
      '<circle cx="12" cy="5" r="2.2"/><path d="M12 7.2V21M7.5 10.2h9M4 14.5a8 8 0 0 0 16 0"/>',
    map:
      '<path d="M9 4 3 6.2v13.6L9 17.6l6 2.2 6-2.2V4l-6 2.2z"/><path d="M9 4v13.6M15 6.2v13.8"/>',
    wheel:
      '<circle cx="12" cy="12" r="7.4"/><circle cx="12" cy="12" r="2.4"/>' +
      '<path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>',
    lantern:
      '<path d="M10 5.4h4M12 2.6v2.8M8.8 8h6.4"/>' +
      '<path d="M8.6 8l-.7 9.6a1.1 1.1 0 0 0 1.1 1.2h6a1.1 1.1 0 0 0 1.1-1.2L15.4 8"/>' +
      '<path d="M9.6 21.4h4.8"/><circle cx="12" cy="13.2" r="2"/>',
    scroll:
      '<path d="M7 3.5h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z"/>' +
      '<path d="M8.6 8h6.8M8.6 12h6.8M8.6 16h4"/>',
    skull:
      '<path d="M12 3c-4.3 0-7.4 3-7.4 6.9 0 2.3 1.2 3.8 2.3 4.7.5.4.8 1 .8 1.6v1.6a2 2 0 0 0 2 2h4.6a2 2 0 0 0 2-2v-1.6c0-.6.3-1.2.8-1.6 1.1-.9 2.3-2.4 2.3-4.7C19.4 6 16.3 3 12 3z"/>' +
      '<circle cx="9.2" cy="10.8" r="1.5" fill="currentColor" stroke="none"/>' +
      '<circle cx="14.8" cy="10.8" r="1.5" fill="currentColor" stroke="none"/><path d="M12 14.6v1.6"/>',
    flintlock:
      '<path d="M2.8 7h14.4a1.4 1.4 0 0 1 1.4 1.4v1.9H2.8z"/>' +
      '<path d="M18.6 8.4c.6-1.2 1.5-1.8 2.6-1.7"/>' +
      '<path d="M14.8 10.3l2.4 6.3a1.6 1.6 0 0 1-.9 2l-1.3.5a1.6 1.6 0 0 1-2-.9l-2.2-5.6"/>' +
      '<path d="M12.3 10.3v1.2a1.4 1.4 0 0 0 1.4 1.4h.8"/>',

    /* ---- ما تحتاجه شاشة العرض ---- */
    crown:
      '<path d="M4 18.4h16"/><path d="M4.6 18.4 3.2 8.6l4.6 3.2L12 5.4l4.2 6.4 4.6-3.2-1.4 9.8"/>',
    swords:
      '<path d="M14.6 3.4h6v6"/><path d="M20.6 3.4 9.4 14.6"/>' +
      '<path d="M9.4 3.4h-6v6"/><path d="M3.4 3.4 14.6 14.6"/>' +
      '<path d="M8.2 16.2 5.6 18.8a1.5 1.5 0 0 0 2.1 2.1l2.6-2.6"/>' +
      '<path d="M15.8 16.2l2.6 2.6a1.5 1.5 0 0 1-2.1 2.1l-2.6-2.6"/>',
    bullet:
      '<path d="M12 2.4c1.9 1.7 2.9 3.7 2.9 5.8v2.3H9.1V8.2c0-2.1 1-4.1 2.9-5.8z"/>' +
      '<path d="M9.1 10.5h5.8v9.9a1.2 1.2 0 0 1-1.2 1.2h-3.4a1.2 1.2 0 0 1-1.2-1.2z"/>' +
      '<path d="M9.1 13.8h5.8M9.1 17.1h5.8"/>',
    wave:
      '<path d="M2.4 8.4q2.4-2.8 4.8 0t4.8 0 4.8 0 4.8 0"/>' +
      '<path d="M2.4 13.2q2.4-2.8 4.8 0t4.8 0 4.8 0 4.8 0"/>' +
      '<path d="M2.4 18q2.4-2.8 4.8 0t4.8 0 4.8 0 4.8 0"/>',
    blade:
      '<path d="M12 2.4 15 9.2v5.4H9V9.2z"/><path d="M6.4 14.6h11.2"/>' +
      '<path d="M12 14.6v5.2"/><path d="M9.8 21.6h4.4"/>',
    cards:
      '<path d="M9.4 3.6h9a1.8 1.8 0 0 1 1.8 1.8v13.2a1.8 1.8 0 0 1-1.8 1.8h-9a1.8 1.8 0 0 1-1.8-1.8V5.4a1.8 1.8 0 0 1 1.8-1.8z"/>' +
      '<path d="M5.6 6.6 4.3 7a1.7 1.7 0 0 0-1.1 2.1l3.3 10.7"/>',
    hourglass:
      '<path d="M6.4 2.8h11.2M6.4 21.2h11.2"/>' +
      '<path d="M8 2.8v3.4c0 2 4 3.8 4 5.8s-4 3.8-4 5.8v3.4"/>' +
      '<path d="M16 2.8v3.4c0 2-4 3.8-4 5.8s4 3.8 4 5.8v3.4"/>',
    rest:
      '<path d="M20.2 14.6A8.4 8.4 0 0 1 9.4 3.8 8.6 8.6 0 1 0 20.2 14.6z"/>',
    fist:
      '<path d="M6.6 11.4V8a1.6 1.6 0 0 1 3.2 0v3.4"/>' +
      '<path d="M9.8 11.4V6.8a1.6 1.6 0 0 1 3.2 0v4.6"/>' +
      '<path d="M13 11.4V7.6a1.6 1.6 0 0 1 3.2 0v3.8"/>' +
      '<path d="M16.2 11.4V9.4a1.6 1.6 0 0 1 3.2 0v4.4a7 7 0 0 1-7 7h-1.6a5.8 5.8 0 0 1-5.8-5.8v-2.6a1.6 1.6 0 0 1 3.2 0"/>',
    smoke:
      '<path d="M7 20.6c-1.7-1.7-1.7-3.4 0-5.1s1.7-3.4 0-5.1"/>' +
      '<path d="M12 20.6c-1.7-2.1-1.7-4.3 0-6.4s1.7-4.3 0-6.4"/>' +
      '<path d="M17 20.6c-1.7-1.7-1.7-3.4 0-5.1s1.7-3.4 0-5.1"/>',
    alert:
      '<path d="M12 3.4 21.3 19.5a1.5 1.5 0 0 1-1.3 2.2H4a1.5 1.5 0 0 1-1.3-2.2z"/>' +
      '<path d="M12 9.4v4.6"/>' +
      '<circle cx="12" cy="17.5" r="1" fill="currentColor" stroke="none"/>',

    /* ---- ما تحتاجه واجهة اللاعب ---- */
    /* شارةُ رتبةٍ للمساعد الأول — سهمان متراكبان، لا نجمةٌ ولا إيموجي */
    chevron:
      '<path d="M5.4 13.6 12 7.4l6.6 6.2"/><path d="M5.4 18.4 12 12.2l6.6 6.2"/>',
    check:
      '<path d="M4.6 12.4 9.4 17.2 19.4 7.2"/>',
    close:
      '<path d="M6 6l12 12M18 6L6 18"/>',
    chevronDown:
      '<path d="M5.6 9.2 12 15.4l6.4-6.2"/>',
    eye:
      '<path d="M2.4 12s3.6-6.2 9.6-6.2S21.6 12 21.6 12s-3.6 6.2-9.6 6.2S2.4 12 2.4 12z"/>' +
      '<circle cx="12" cy="12" r="2.8"/>',
    eyeOff:
      '<path d="M9.6 6.1A8.9 8.9 0 0 1 12 5.8c6 0 9.6 6.2 9.6 6.2a17 17 0 0 1-2.9 3.7"/>' +
      '<path d="M6.4 8.1A17 17 0 0 0 2.4 12s3.6 6.2 9.6 6.2a9 9 0 0 0 3.4-.65"/>' +
      '<path d="M10 10.1a2.8 2.8 0 0 0 3.9 3.9"/><path d="M3.6 3.6l16.8 16.8"/>',
    lock:
      '<rect x="4.6" y="10.2" width="14.8" height="10.4" rx="2.2"/>' +
      '<path d="M8.2 10.2V7.4a3.8 3.8 0 0 1 7.6 0v2.8"/>',
    plus:
      '<path d="M12 5.4v13.2M5.4 12h13.2"/>',
    minus:
      '<path d="M5.4 12h13.2"/>',
    users:
      '<circle cx="9" cy="8.2" r="3.2"/>' +
      '<path d="M2.8 20.2a6.2 6.2 0 0 1 12.4 0"/>' +
      '<path d="M16.2 5.4a3.2 3.2 0 0 1 0 6.2M17.4 14.6a6.2 6.2 0 0 1 3.8 5.6"/>',
    door:
      '<path d="M14.6 3.4H5.8a1.4 1.4 0 0 0-1.4 1.4v14.4a1.4 1.4 0 0 0 1.4 1.4h8.8"/>' +
      '<path d="M18.2 12H9.8M15.4 8.6 18.8 12l-3.4 3.4"/>',
    dots:
      '<circle cx="12" cy="5.2" r="1.2" fill="currentColor" stroke="none"/>' +
      '<circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>' +
      '<circle cx="12" cy="18.8" r="1.2" fill="currentColor" stroke="none"/>',
    bolt:
      '<path d="M13.4 2.6 4.8 13.4h6L10.6 21.4l8.6-10.8h-6z"/>',
    telescope:
      '<path d="M3.2 12.6 8 7.8l3.4 3.4-4.8 4.8a2.4 2.4 0 0 1-3.4-3.4z"/>' +
      '<path d="M9.6 6.2 14.4 1.4l4.4 4.4-4.8 4.8z"/>' +
      '<path d="M11 15.2 13.6 22M9 16.4 7.2 22"/>',
    handshake:
      '<path d="M2.6 11.4 6.2 7.8h4l2 1.8 2-1.8h3.6l3.6 3.6"/>' +
      '<path d="M12.2 9.6 9 12.8a1.6 1.6 0 0 0 2.2 2.3l1-1 2.4 2.4a1.5 1.5 0 0 0 2.2-2.1"/>' +
      '<path d="M6.2 7.8v8.4M17.8 7.8v8.4"/>',
    flag:
      '<path d="M5.6 21.4V3.4"/><path d="M5.6 4.6h11.8l-2.2 3.8 2.2 3.8H5.6"/>',
    moon:
      '<path d="M20.2 14.6A8.4 8.4 0 0 1 9.4 3.8 8.6 8.6 0 1 0 20.2 14.6z"/>',
    ship:
      '<path d="M3.4 15.6h17.2q-1.4 4.6-5 6H8.4q-3.6-1.4-5-6z"/>' +
      '<path d="M5.8 15.6V10h12.4v5.6"/><path d="M12 10V3.4M12 6.2h5"/>',
  };

  let injected = false;

  function inject() {
    if (injected || document.getElementById('ftk-icon-sprite')) { injected = true; return; }
    injected = true;
    const symbols = Object.keys(PATHS).map((k) =>
      '<symbol id="i-' + k + '" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
      ' stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + PATHS[k] + '</symbol>'
    ).join('');
    // نحقن عبر <div> لا عبر innerHTML على <svg>: مُحلِّل HTML يتعامل مع محتوى
    // SVG الأجنبي بثقة في كل المتصفحات، بخلاف SVGElement.innerHTML.
    const wrap = document.createElement('div');
    wrap.id = 'ftk-icon-sprite';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    wrap.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0">' + symbols + '</svg>';
    document.body.prepend(wrap);
  }

  if (document.body) inject();
  else document.addEventListener('DOMContentLoaded', inject, { once: true });

  return {
    inject,
    /** ترميزُ أيقونةٍ جاهزٌ للحقن في قالب */
    svg: (name, cls) => '<svg class="' + (cls || 'ico') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>',
    /** للفحص فقط */
    names: Object.keys(PATHS),
  };
})();
