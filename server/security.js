// أسرار الدخول إلى المقاعد. خارج حالة اللعبة عمداً: لا تدخل في أي بث أو سجل، ولا يُحفظ هنا إلا بصمتها
const crypto = require('crypto');

const newSeatKey = () => crypto.randomBytes(24).toString('base64url'); // 192 بت
const fingerprint = (secret) => crypto.createHash('sha256').update(secret).digest();
// رمز الرجوع: 16 خانة مستقلة من Base32 = 80 بت. بلا I L O U كي لا تختلط الحروف عند القراءة
const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newRecoveryCode = () => [...crypto.randomBytes(16)].map((b) => BASE32[b & 31]).join('').match(/.{4}/g).join('-');
// كما يكتبه الناس أو يلصقونه: أحرف صغيرة، مسافات، شرطات، O بدل 0. غير ذلك: لا شيء
function cleanRecoveryCode(text) {
  if (typeof text !== 'string' || text.length > 40) return null;
  const code = text.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return code.length === 16 ? code : null;
}
const matches = (stored, secret) => !!stored && typeof secret === 'string' && crypto.timingSafeEqual(stored, fingerprint(secret));

// ===== حدود المحاولات =====
// عدّاد أخطاء لكل مصدر. تنتهي النافذة بعد مدتها من أول خطأ ولا يمددها شيء، فلا قفل دائم.
// ذاكرته محدودة: تخرج المنتهية ثم الأقدم
class Tries {
  constructor(windowMs, max = 10000) { this.windowMs = windowMs; this.max = max; this.seen = new Map(); }

  count(key) {
    const e = this.seen.get(key);
    if (e && Date.now() >= e.until) { this.seen.delete(key); return 0; }
    return e ? e.n : 0;
  }

  fail(key) {
    if (this.count(key)) { this.seen.get(key).n += 1; return; }
    if (this.seen.size >= this.max) {
      for (const [k, e] of this.seen) if (Date.now() >= e.until) this.seen.delete(k);
      while (this.seen.size >= this.max) this.seen.delete(this.seen.keys().next().value);
    }
    this.seen.set(key, { n: 1, until: Date.now() + this.windowMs });
  }
}

// IPv6: مشترك واحد يملك شبكة /64 كاملة، فتُحسب كعنوان واحد
function networkId(address) {
  const a = String(address || '').replace(/^::ffff:(?=\d+\.)/i, '');
  if (!a.includes(':')) return a;
  const [head, tail = ''] = a.split('::'), h = head.split(':').filter(Boolean), t = tail.split(':').filter(Boolean);
  return [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t].slice(0, 4).join(':');
}

// { id, shared } شبكة المتصل. shared: أمامه وسيط لا نعرفه، فقد يكون العنوان لكل اللاعبين
function networkOf(handshake, trustedProxies) {
  const chain = String(handshake.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  const known = trustedProxies > 0 && chain.length >= trustedProxies;
  return { id: networkId(known ? chain[chain.length - trustedProxies] : handshake.address), shared: !known && chain.length > 0 };
}

module.exports = { Tries, networkOf, newSeatKey, newRecoveryCode, cleanRecoveryCode, fingerprint, matches };
