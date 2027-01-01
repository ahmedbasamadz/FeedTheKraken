/* حالة الاتصال والأوامر المنقطعة [N405][F3][E13][ف36] — مشتركة بين صفحات اللاعب والراوي وشاشة العرض.
   - confirmed: السيرفر أكد مكان هذه الصفحة (مقعد أو لوحة أو شاشة) على الاتصال الحالي. قبلها لا يُرسل أمر، ولا يُحفظ ليُرسل لاحقًا
   - كل أمر له رقم. إن ضاع رده تسأل الصفحة عنه عند الرجوع، ولا تكرره وحدها */
// show و words اختياريان: صفحة ترسم الشريط بنفسها وتقول الكلام بأسلوبها. بدونهما يبقى كل شيء كما هو
window.FTKConn = function (socket, {ask, say, has, show, words = {}}) {
  let confirmed = false, inside = false, boot = null, slow = null, blank = null;
  const sent = new Map(); // رقم الأمر -> ما يُستدعى حين تُعرف نتيجته
  const note = document.createElement('div');
  note.id = 'connNote'; note.hidden = true;
  note.setAttribute('role', 'status'); note.setAttribute('aria-live', 'polite');
  note.style.cssText = 'position:fixed;inset-inline:0;top:0;z-index:9999;padding:.55rem 1rem;text-align:center;font-weight:700;background:#8a2d1c;color:#fff;pointer-events:none';
  document.body.appendChild(note);
  let early = true; setTimeout(() => { early = false; draw(); }, 1500); // أول اتصال عند فتح الصفحة ليس انقطاعًا

  function draw() {
    const kind = inside ? (!confirmed ? 'lost' : slow ? 'slow' : '') : (!socket.connected && !early ? 'lost' : '');
    if (show) return show(kind);
    const text = {lost: 'انقطع الاتصال. نحاول الرجوع الآن…', slow: 'ننتظر رد السيرفر على اختيارك…'}[kind] || '';
    if (note.textContent !== text) note.textContent = text;
    note.hidden = !text;
    document.documentElement.style.setProperty('--conn-note', text ? note.offsetHeight + 'px' : '0px'); // التنبيهات تنزل تحت الشريط
  }
  function down() { confirmed = false; clearTimeout(slow); slow = null; draw(); }
  socket.on('disconnect', down);
  socket.on('connect', () => { draw(); if (inside) ask(); });
  addEventListener('offline', down);
  addEventListener('online', () => { if (inside && socket.connected) ask(); });

  return {
    get confirmed() { return confirmed; },
    pending: () => [...sent.keys()],
    // السيرفر أكد المكان. settled: ما وصله من أوامر ضاع ردها. الباقي لم يصل، وهو يرفضه لو وصل متأخرًا
    up(r) {
      const back = inside && !confirmed;
      inside = confirmed = true; boot = r.boot || boot;
      for (const [aid, done] of back ? [...sent] : []) {
        sent.delete(aid);
        const known = r.settled?.[aid];
        if (!known) say(words.missed || 'لم يصل اختيارك بسبب الانقطاع. أعده إن كان ما زال مناسبًا.');
        else if (known.ok) say(words.arrived || 'وصل اختيارك قبل الانقطاع.');
        done(known || {ok: false, lost: true}, true);
      }
      draw();
      // حالة ضاعت في الطريق تُطلب من جديد، فلا تبقى الصفحة فارغة
      clearTimeout(blank);
      blank = setTimeout(() => { if (confirmed && !has()) ask(); }, 2000);
    },
    act(ev, p, done) {
      if (!confirmed) { say(words.unsent || 'لم يُرسل: لا يوجد اتصال الآن. أعد اختيارك بعد الرجوع.'); return false; }
      const aid = [...crypto.getRandomValues(new Uint8Array(9))].map(b => b.toString(36).padStart(2, '0')).join('');
      sent.set(aid, done);
      const wait = setTimeout(() => { if (sent.has(aid) && confirmed) { slow = wait; draw(); } }, 4000);
      socket.emit(ev, {...p, aid}, (r) => {
        clearTimeout(wait); if (slow === wait) { slow = null; draw(); }
        if (!sent.delete(aid)) return; // عُرفت نتيجته عند الرجوع
        done(r, false);
      });
      return true;
    },
    out() { inside = confirmed = false; sent.clear(); draw(); },
    // الغرفة غير موجودة. إعادة التشغيل تُذكر فقط إن تأكدت: علامة السيرفر تغيّرت
    goneWhy: (now, before = boot) => (now && before && now !== before ? 'restart' : 'gone'),
    get boot() { return boot; },
    restarted: (now, before = boot) => !!now && !!before && now !== before,
    TEXT: {
      restart: 'أُعيد تشغيل السيرفر، فضاعت الغرفة ولا يمكن إكمال لعبتها.',
      gone: 'هذه الغرفة لم تعد متاحة.',
      idle: 'انتهت مدة الغرفة: مرت ساعة كاملة بلا أي لاعب أو راوٍ متصل.',
      ended: 'انتهت مدة عرض النتيجة (نصف ساعة بعد نهاية اللعبة)، وأُغلقت الغرفة.',
    },
  };
};
