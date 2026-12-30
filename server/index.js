// ============================================
// Feed the Kraken - Server
// Express + Socket.io
// ============================================

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const { GameRoom } = require('./game/GameRoom');
const C = require('./game/constants');
const { Tries, networkOf, newSeatKey, newRecoveryCode, cleanRecoveryCode, fingerprint, matches } = require('./security');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static('public'));
app.get('/health', (_, res) => res.json({ ok: true }));

const rooms = new Map(); // code -> GameRoom

// إحصاءات عامة للصفحة الرئيسية — لا تكشف أي معلومة عن اللاعبين أو الأدوار
app.get('/api/stats', (_, res) => {
  let players = 0;
  for (const room of rooms.values()) players += room.players.length;
  res.json({ rooms: rooms.size, players });
});

// رمز استرجاع الراوي: سرّي لكل غرفة، يُعطى لمنشئها فقط عند الإنشاء.
// يُحفظ خارج GameRoom عمداً كي لا يدخل في أي حالة مبثوثة أو سجل.
const narratorKeys = new Map(); // code -> key
const cleanKey = (k) => (typeof k === 'string' ? k.toUpperCase().replace(/[^A-Z0-9]/g, '') : '');
function genNarratorKey() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const part = () => Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('');
  return `${part()}-${part()}-${part()}`;
}
function narratorKeyMatches(code, key) {
  const a = Buffer.from(cleanKey(narratorKeys.get(code)));
  const b = Buffer.from(cleanKey(key));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function checkName(name) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('أدخل اسماً');
  if (name.trim().length > C.NAME_MAX) throw new Error(`الاسم طويل: ${C.NAME_MAX} حرفاً على الأكثر`);
}
const findRoom = (code) => (typeof code === 'string' ? rooms.get(code.trim().toUpperCase()) : undefined);

function genCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

// إرسال الحالة لكل من في الغرفة (كل واحد حسب صلاحياته)
function broadcast(room) {
  watchRoom(room); // كل ما يغيّر الغرفة أو حضورها يمر من هنا
  const now = Date.now(), pub = { ...room.publicState(), now }; // [E19] عمر آخر ورقة يُقاس بساعة السيرفر، لا بساعة الجوال
  io.to(`narrator:${room.code}`).emit('state', { ...pub, narrator: room.narratorState() });
  io.to(`display:${room.code}`).emit('state', { ...room.screenState(), now });
  for (const p of room.players) {
    if (p.connected) toSeat(p, 'state', { ...pub, you: { ...room.privateState(p.id), recoveryNo: seatAuth.get(p)?.recoveryNo } });
  }
}

// لكل صفحات هذا المقعد المفتوحة الآن، ولها فقط [ف32]
function toSeat(player, ...message) {
  for (const id of seatSockets.get(player) || []) io.to(id).emit(...message);
}

// [N305] أسرار كل لاعب محفوظة على الخادم كي لا تضيع إن كان منقطعاً لحظة إرسالها.
// خارج GameRoom عمداً: لا تدخل في أي حالة مبثوثة، ولا تُرسل إلا لصاحبها.
const secretLogs = new WeakMap(); // room -> Map(playerId -> [{ info, round }])
function secretsOf(room, playerId) {
  if (!secretLogs.has(room)) secretLogs.set(room, new Map());
  const log = secretLogs.get(room);
  if (!log.has(playerId)) log.set(playerId, []);
  return log.get(playerId);
}

// تسليم نتيجة فيها معلومات سرية للشخص المعني فقط
function deliverResult(room, result) {
  if (!result) return;
  if (result.first) deliverResult(room, result.first);
  // [F06/Floging] بثّ الأحداث العامة (نتائج Map Actions العامة) كإشعار لكل الأطراف
  if (result.public) {
    const toast = { title: 'حدث هام على ظهر السفينة! ⚠️', message: result.public.message };
    io.to(`narrator:${room.code}`).emit('public_toast', toast);
    io.to(`display:${room.code}`).emit('public_toast', { ...toast, message: result.public.screen || toast.message });
    for (const p of room.players) toSeat(p, 'public_toast', toast);
  }
  if (result.secretFor) {
    const target = room.player(result.secretFor);
    if (target) {
      const n = secretsOf(room, target.id).push({ info: result.info, round: room.round }) - 1;
      toSeat(target, 'secret', result.info, { n });
    }
    io.to(`narrator:${room.code}`).emit('secret_log', { for: target?.name, info: result.info });
  }
  if (result.promptFor) {
    const target = room.player(result.promptFor);
    if (target) toSeat(target, 'prompt', result.info);
  }
}

// ===== اللاعب المنقطع =====
// لا إجراء آلي إلا إذا: اللاعب غائب الآن + نفس الغياب الذي بدأ العدّ + انتهت مهلته كاملة.
// كل الاتصالات الحية لكل مقعد: لاعب بتبويبين حاضر ما دام أحدهما مفتوحاً [R1]
const seatSockets = new WeakMap(); // player -> Set(socketId)
// غياب واحد = سجل واحد. الوقت يُحسب فقط ما دام في الغرفة لاعب حاضر ينتظر [ص3]
const absences = new WeakMap(); // player -> { left, runningSince, lostAt, renewed, confirmed, timer }
const emptied = new WeakMap(); // room -> { at, by, clean, alone } لحظة غياب آخر لاعب حاضر
// بعد الموعد فرصة قصيرة ثابتة لرجوع في الطريق، وأطول إن تأخر المؤقت نفسه (الخادم كان مشغولاً) [R6]
const CONFIRM_MS = 300, LATE_MS = 50, LATE_EXTRA_MS = 2000;

const roomEmpty = (room) => !room.players.some((p) => p.alive && p.connected);

function attachSeat(room, player, socketId, isNew = false) {
  const wasEmpty = (isNew || !player.connected) && !room.players.some((p) => p !== player && p.alive && p.connected);
  if (!seatSockets.has(player)) seatSockets.set(player, new Set());
  seatSockets.get(player).add(socketId);
  stopClock(absences.get(player));
  absences.delete(player);
  player.socketId = socketId;
  player.connected = true;
  player.graceOver = false;
  if (seatAuth.has(player)) seatAuth.get(player).guest = null; // رجع: رمز الراوي لم يعد له معنى
  if (wasEmpty && player.alive) resumeAbsences(room, player);
  clearTimeout(holds.get(player));
  holds.delete(player);
  room.tryStart(); // كان الوحيد الناقص
}

// ===== عمر الغرفة [E14][ف35] =====
// علامة عامة لهذا التشغيل: تعرف بها الصفحة أن السيرفر أُعيد تشغيله فعلاً، لا أن الغرفة انتهت فقط [ف36]
const BOOT = crypto.randomBytes(9).toString('base64url');
const narrators = new WeakMap(); // room -> Set(socketId) لوحات الراوي المفتوحة الآن
const life = new WeakMap(); // room -> { kind, timer }
const present = (room) => narrators.get(room)?.size > 0 || room.players.some((p) => p.connected);

// يبدأ العدّ حين يتغيّر حال الغرفة فقط. شاشة عرض أو زائر أو طلب مرفوض لا يغيّره. مستقل عن مهلة الغياب أثناء اللعب
function watchRoom(room) {
  if (rooms.get(room.code) !== room) return;
  const kind = room.phase === 'game_over' ? 'ended' : present(room) ? 'busy' : 'idle';
  const now = life.get(room);
  if (now?.kind === kind) return;
  clearTimeout(now?.timer);
  const mine = { kind, timer: null };
  life.set(room, mine);
  if (kind === 'busy') return;
  mine.timer = setTimeout(() => setImmediate(() => { // رجوع وصل قبل الموعد يُعالج أولاً
    if (life.get(room) === mine) closeRoom(room, kind);
  }), kind === 'ended' ? C.ROOM_RESULT_MS : C.ROOM_IDLE_MS);
}

// تنتهي الغرفة مرة واحدة: مؤقتاتها ومفاتيحها وصلاحية كل اتصال فيها. الاتصالات نفسها تبقى لتعرض السبب
function closeRoom(room, reason) {
  if (rooms.get(room.code) !== room) return; // الكود قد يكون لغرفة جديدة
  rooms.delete(room.code);
  narratorKeys.delete(room.code);
  clearTimeout(life.get(room)?.timer);
  const channels = [`narrator:${room.code}`, `display:${room.code}`], ids = new Set(channels.flatMap((c) => [...(io.sockets.adapter.rooms.get(c) || [])]));
  for (const p of room.players) {
    for (const id of seatSockets.get(p) || []) ids.add(id);
    stopClock(absences.get(p));
    clearTimeout(holds.get(p));
    forgetAttempt(p);
    for (const map of [absences, holds, seatAuth, seatSockets]) map.delete(p);
  }
  for (const map of [life, narrators, emptied, released, secretLogs, receipts]) map.delete(room);
  for (const id of ids) {
    io.to(id).emit('room_closed', { reason });
    io.sockets.sockets.get(id)?.data.leaveRoom();
  }
}

// ===== أمر واحد يُنفَّذ مرة واحدة [F3] =====
// الصفحة تعطي كل أمر رقماً. تكراره يعيد الرد المختصر نفسه، وبعد الانقطاع تسأل عنه بدل أن تكرره
const receipts = new WeakMap(); // room -> Map(who -> Map(aid -> { ok, error, reply })) لكل مقعد سجله، فلا يمحو أحد سجل غيره
const goodAid = (aid) => typeof aid === 'string' && aid.length > 0 && aid.length <= 64;
function receiptsOf(room, who) {
  if (!receipts.has(room)) receipts.set(room, new Map());
  const all = receipts.get(room);
  if (!all.has(who)) all.set(who, new Map());
  return all.get(who);
}
function keep(log, key, receipt) {
  log.set(key, receipt);
  if (log.size > 100) log.delete(log.keys().next().value);
}
function once(room, who, aid, run) {
  if (!goodAid(aid)) return run();
  const log = receiptsOf(room, who), known = log.get(aid);
  if (known) { if (!known.ok) throw new Error(known.error); return known.reply; }
  try {
    const reply = run();
    keep(log, aid, { ok: true, reply });
    return reply;
  } catch (e) {
    const error = spoken(e);
    keep(log, aid, { ok: false, error });
    throw new Error(error);
  }
}
// ما وصل من هذه الأوامر. ما لم يصل يُعلَّم، فلو جاء متأخراً من اتصال قديم يُرفض: الصفحة قالت لصاحبها إنه لم يصل
function settledOf(room, who, pending) {
  if (!Array.isArray(pending)) return undefined;
  const log = receiptsOf(room, who), settled = {};
  for (const aid of pending.filter(goodAid).slice(0, 20)) {
    const known = log.get(aid);
    if (known) settled[aid] = { ok: known.ok, error: known.error };
    else keep(log, aid, { ok: false, error: 'انقطع الاتصال قبل وصول هذا الاختيار' });
  }
  return settled;
}

// ===== غرفة الانتظار [ف34] =====
// مقعد المنقطع محجوز له مدة واحدة من لحظة فقد آخر صفحة له، لا يمددها شيء. لا علاقة لها بمهلة الغياب أثناء اللعب
const holds = new WeakMap(); // player -> timer
const released = new WeakMap(); // room -> Map(playerId -> بصمة مفتاحه السابق): ليعرف صاحبه وحده لماذا لم يرجع

function holdSeat(room, player) {
  const timer = setTimeout(() => setImmediate(() => { // رسالة رجوع وصلت قبل الموعد تُعالج أولاً
    if (holds.get(player) !== timer || rooms.get(room.code) !== room) return;
    holds.delete(player);
    if (!room.removeFromLobby(player.id)) return;
    if (!released.has(room)) released.set(room, new Map());
    released.get(room).set(player.id, seatAuth.get(player)?.key);
    forgetAttempt(player);
    seatAuth.delete(player);
    seatSockets.delete(player);
    io.to(`narrator:${room.code}`).emit('recovery_void', { playerId: player.id });
    try { room.tryStart(); broadcast(room); } catch (e) { console.error('[lobby] release failed:', e.message); }
  }), C.LOBBY_HOLD_MS);
  holds.set(player, timer);
}

// يعيد true إن تغيّر شيء يستحق البث
function detachSeat(room, player, socketId, clean) {
  const live = seatSockets.get(player);
  if (!live?.delete(socketId)) return false; // [B3][E20] اتصال لم يعد يخص هذا المقعد
  if (live.size) {
    if (player.socketId === socketId) player.socketId = [...live].pop();
    return true;
  }
  const at = performance.now();
  player.connected = false;
  player.graceOver = false;
  if (room.phase === 'lobby') { holdSeat(room, player); return true; }
  absences.set(player, { left: C.OFFLINE_WAIT_MS, runningSince: null, lostAt: at, renewed: false, confirmed: false, timer: null });
  if (!roomEmpty(room)) { runClock(room, player); return true; }
  // غاب آخر لاعب حاضر: يتوقف العدّ للجميع حتى يرجع أحد
  const others = room.players.filter((p) => p !== player && absences.has(p));
  others.forEach((p) => stopClock(absences.get(p)));
  emptied.set(room, { at, by: player, clean, alone: others.every((p) => at - absences.get(p).lostAt > C.REFRESH_GAP_MS) });
  return true;
}

// [ص3] أول لاعب يرجع إلى غرفة خالية. كل غياب يأخذ مهلة جديدة مرة واحدة على الأكثر:
// - انقطاع جماعي فعلي: مهلة كاملة لمن لم تنته مهلته قبل الانقطاع ولم يأخذ مهلة جديدة في نفس الغياب
// - تحديث صفحة آخر لاعب حاضر، أو استمرار نفس الحادثة: يُكمل العدّ من حيث توقف
function resumeAbsences(room, first) {
  const e = emptied.get(room);
  emptied.delete(room);
  const refresh = !!e && e.by === first && e.clean && e.alone && performance.now() - e.at <= C.REFRESH_GAP_MS;
  for (const p of room.players) {
    const a = absences.get(p);
    if (!a || !p.alive || p.connected || p.graceOver) continue;
    if (!refresh && !a.renewed) { a.renewed = true; a.left = C.OFFLINE_WAIT_MS; a.confirmed = false; }
    runClock(room, p);
  }
}

function stopClock(a) {
  if (!a) return;
  clearTimeout(a.timer);
  a.timer = null;
  if (a.runningSince !== null) a.left = Math.max(0, a.left - (performance.now() - a.runningSince));
  a.runningSince = null;
}

function runClock(room, player) {
  const a = absences.get(player);
  clearTimeout(a.timer);
  a.runningSince = performance.now();
  const again = (ms) => { const t = setTimeout(() => check(t), ms); a.timer = t; };
  const check = (t) => {
    if (absences.get(player) !== a || a.timer !== t) return; // رجع اللاعب، أو توقف العدّ: مؤقت قديم لا يفعل شيئاً
    if (roomEmpty(room)) { stopClock(a); return; } // آخر حاضر خرج من اللعبة دون أن ينقطع
    const over = performance.now() - a.runningSince - a.left;
    if (over < 0) return again(Math.ceil(-over));
    if (!a.confirmed) { // تُحسب من نفس الوقت المتبقي، فلا يعيدها تحديث الصفحة من البداية
      a.confirmed = true;
      a.left = over > LATE_MS ? LATE_EXTRA_MS : CONFIRM_MS;
      a.runningSince = performance.now();
      return again(a.left);
    }
    a.timer = null;
    player.graceOver = true;
    try { settleAbsent(room); broadcast(room); } catch (e) { console.error('[offline] fallback failed:', e.message); }
  };
  again(Math.ceil(a.left));
}

// تنفيذ ما تنتظره اللعبة من الغائبين الذين انتهت مهلتهم، وتسليم الأسرار لأصحابها فقط
function settleAbsent(room) {
  // الإجراء الذي سبقه نجح فعلاً، فخطأ هنا لا يجوز أن يُظهره فاشلاً أو يمنع البث
  try {
    for (const result of room.runOfflineFallbacks()) deliverResult(room, result);
  } catch (e) { console.error('[offline] fallback failed:', e.message); }
}

// ===== الدخول إلى المقعد [D1][ف31] =====
// معرّف اللاعب وكود الغرفة واسمه معلنة للجميع ولا تفتح شيئاً. يفتح المقعد أحد ثلاثة:
// - key: مفتاح المتصفح، يُعطى عند الانضمام ويعيد صاحبه وحده بعد التحديث والانقطاع
// - recovery: رمز الرجوع الشخصي، لمرة واحدة، ينقل المقعد ولو كان متصلاً
// - guest: رمز من راوي الغرفة لمقعد منقطع فقط، لمرة واحدة ومدة قصيرة
// البصمات فقط محفوظة هنا، مرتبطة باللاعب نفسه في هذه الغرفة، فلا تفتح مقعداً أو غرفة أخرى
const seatAuth = new WeakMap(); // player -> { key, recovery, recoveryNo, guest: { code, until }, used: { code, attempt, until } }

const secretOf = (code) => fingerprint(cleanRecoveryCode(code));

// مفتاح ورمز جديدان، ويبطل كل ما كان يفتح هذا المقعد
function issueSeat(player) {
  const seatKey = newSeatKey(), recoveryCode = newRecoveryCode(), recoveryNo = (seatAuth.get(player)?.recoveryNo || 0) + 1;
  seatAuth.set(player, { key: fingerprint(seatKey), recovery: secretOf(recoveryCode), recoveryNo, guest: null, used: null });
  return { seatKey, recoveryCode, recoveryNo };
}

// { player, used } للمقعد الذي يفتحه هذا الرمز الآن، أو لا شيء. الرموز تنتهي بنهاية اللعبة.
// used: انقطع الاتصال قبل أن يصل الرد، فالجهاز نفسه يعيد طلبه بنفس رقم محاولته السري. بدونه الرمز المستعمل ميت
function seatByRecovery(room, text, attempt) {
  const code = cleanRecoveryCode(text), now = Date.now();
  if (!code || room.phase === 'game_over') return null;
  for (const player of room.players) {
    const a = seatAuth.get(player);
    if (!a) continue;
    const guest = a.guest && !player.connected && now < a.guest.until && matches(a.guest.code, code);
    if (matches(a.recovery, code) || guest) {
      const known = goodAttempt(attempt);
      return { player, used: known ? { code: fingerprint(code), attempt: fingerprint(attempt), until: now + C.RECOVERY_RETRY_MS } : null };
    }
    if (a.used && now < a.used.until && matches(a.used.code, code) && matches(a.used.attempt, attempt)) return { player, used: a.used, repeat: true };
  }
  return null;
}

// ===== إعادة طلب الدخول [N301] =====
// ضغطتان، أو انقطاع قبل وصول الرد: نفس الطلب يحمل نفس رقم المحاولة السري، فيرجع إلى مقعده ولا يأخذ مقعداً ثانياً.
// ينتهي الرقم حين يُستعمل المفتاح (وصل الرد)، أو يُفتح المقعد برمز رجوع، أو يفضى المقعد
const joinAttempts = new Map(); // بصمة المحاولة -> { room, player }
const attemptOf = new WeakMap(); // player -> بصمة المحاولة
const attemptKey = (attempt) => fingerprint(attempt).toString('hex');
const goodAttempt = (attempt) => typeof attempt === 'string' && attempt.length >= 22 && attempt.length <= 64;
function rememberAttempt(room, player, attempt) {
  if (!goodAttempt(attempt)) return;
  joinAttempts.set(attemptKey(attempt), { room, player });
  attemptOf.set(player, attemptKey(attempt));
}
function forgetAttempt(player) {
  const key = attemptOf.get(player);
  if (joinAttempts.get(key)?.player === player) joinAttempts.delete(key);
  attemptOf.delete(player);
}

function dropNarratorCodes(room) {
  io.to(`narrator:${room.code}`).emit('recovery_void', {}); // لوحة أخرى لنفس الراوي قد تعرض رمزاً انتهى
  for (const p of room.players) if (seatAuth.has(p)) seatAuth.get(p).guest = null;
}

// تُغلق صفحات المقعد القديمة: تفقد صلاحيتها فوراً، ثم يصلها السبب وينقطع اتصالها
function closePages(ids, reason) {
  // حتى قبل أن ينقطع الاتصال فعلاً لا تُقبل منه رسالة أخرى
  for (const id of ids) { const s = io.sockets.sockets.get(id); if (s) s.data.closed = true; }
  for (const id of ids) io.to(id).emit('seat_closed', { reason });
  setImmediate(() => ids.forEach((id) => io.in(id).disconnectSockets(true)));
}

// الغرفة المستهدفة كما كُتبت، موجودة كانت أو لا، فلا يختلف العدّ ولا يكشف وجودها
const targetKey = (code) => `r:${typeof code === 'string' ? code.trim().toUpperCase().slice(0, 8) : ''}`;

// [F4][ف33] المحاولات الخاطئة: كود الغرفة لكل اتصال وشبكة، ورموز الرجوع لكل اتصال وشبكة وغرفة
const roomTries = new Tries(C.LIMIT_WINDOW_MS), recoveryTries = new Tries(C.RECOVERY_WINDOW_MS);

let proxyWarned = false;
function warnProxy() {
  if (proxyWarned) return;
  proxyWarned = true;
  console.warn('[limits] X-Forwarded-For received but TRUSTED_PROXIES is not set: all players may count as one network');
}

// [N302] رسائل اللعبة عربية ومقصودة. أي خطأ آخر برمجي: يُسجَّل هنا ولا يصل نصه للاعب
function spoken(e) {
  if (e.constructor === Error && /[\u0600-\u06FF]/.test(e.message)) return e.message;
  console.error('[message] failed:', e);
  return 'تعذّر تنفيذ هذا الطلب';
}

// رفض له سبب تفهمه الصفحة
function refuse(message, reason) { throw Object.assign(new Error(message), { reason }); }

io.on('connection', (socket) => {
  let myRoom = null;
  let myPlayerId = null;
  let isNarrator = false;

  const net = networkOf(socket.handshake, C.TRUSTED_PROXIES);
  const connKey = `c:${socket.id}`, netKey = `n:${net.id}`;
  if (net.shared) warnProxy();
  const over = (tries, limits, factor = 1) => tries.count(connKey) >= limits.connection || tries.count(netKey) >= limits.network * factor;

  // غرفة بكودها. بعد الحد يُرفض الجميع بنفس الرد قبل البحث، فلا يُعرف هل الكود موجود
  const roomByCode = (code) => {
    if (over(roomTries, C.ROOM_TRIES)) refuse('محاولات كثيرة بكود خاطئ. انتظر دقيقة ثم حاول', 'limit');
    const room = findRoom(code);
    if (room) return room;
    roomTries.fail(connKey); roomTries.fail(netKey);
    return refuse('كود الغرفة غير صحيح', 'room');
  };
  // قبل فحص أي رمز رجوع. غرفة عليها محاولات كثيرة: يُمنع من سبق له خطأ، ويبقى الباب لغيره فلا يُقفل على صاحب المقعد.
  // خلف وسيط غير معروف يبدو الجميع شبكة واحدة، فلا يُحسب خطأ غيره عليه
  const guardRecovery = (code) => {
    const failed = recoveryTries.count(connKey) > 0 || (!net.shared && recoveryTries.count(netKey) > 0);
    if (over(recoveryTries, C.RECOVERY_TRIES, net.shared ? C.SHARED_RECOVERY_FACTOR : 1) || (failed && recoveryTries.count(targetKey(code)) >= C.RECOVERY_TRIES.room)) {
      refuse('محاولات كثيرة برمز خاطئ. انتظر دقائق ثم حاول', 'limit');
    }
  };
  const wrongSecret = (code, message, reason) => {
    for (const key of [connKey, netKey, targetKey(code)]) recoveryTries.fail(key);
    refuse(message, reason);
  };

  const safe = (handler) => (message, ackArg) => {
    // رسالة بلا محتوى صالح = رسالة فارغة، وكل معالج يفحص حقوله
    const payload = message && typeof message === 'object' && !Array.isArray(message) ? message : {};
    // [F1] الرد يُستدعى فقط إن كان دالة — قيمة مشوّهة من عميل واحد لا تُسقط السيرفر
    const ack = typeof ackArg === 'function' ? ackArg : null;
    try {
      if (socket.data.closed) throw new Error('أُغلقت هذه الصفحة - افتحها من جديد');
      const result = handler(payload);
      if (myRoom) { settleAbsent(myRoom); broadcast(myRoom); }
      if (ack) ack({ ok: true, ...((result && typeof result === 'object') ? result : {}) });
    } catch (e) {
      const error = spoken(e);
      if (ack) ack({ ok: false, error, reason: e.reason, boot: ['room', 'limit'].includes(e.reason) ? BOOT : undefined });
      else socket.emit('error_msg', error);
    }
  };

  // هذا الاتصال يترك المقعد الذي كان يتحكم به: مقعد بلا اتصال = لاعب منقطع
  // [B3][E20] إلا إذا كان اتصال أحدث قد أخذ المقعد، فالاتصال القديم لا يغيّر شيئاً
  const leaveSeat = (keepPlayerId = null, clean = true) => {
    const p = myRoom && myPlayerId ? myRoom.player(myPlayerId) : null;
    if (!p || p.id === keepPlayerId || !detachSeat(myRoom, p, socket.id, clean)) return;
    // خطأ في البث لا يجوز أن يُسقط السيرفر وكل الغرف [E4]
    try { broadcast(myRoom); } catch (e) { console.error('[disconnect] broadcast failed:', e.message); }
  };

  // دور واحد لكل اتصال: من دخل غرفة أو غيّر دوره لا يبقى يستقبل ما كان له قبلها
  const enter = (room, playerId, channel) => {
    // راوٍ ترك غرفته أو دوره فيها: ما أصدره من رموز رجوع ينتهي معه. تحديث لوحته أو انقطاعها ليس تركاً
    if (isNarrator && (myRoom !== room || channel !== 'narrator')) { dropNarratorCodes(myRoom); narratorGone(); }
    leaveChannels();
    myRoom = room; myPlayerId = playerId; isNarrator = channel === 'narrator';
    if (channel) socket.join(`${channel}:${room.code}`);
    if (!isNarrator) return;
    if (!narrators.has(room)) narrators.set(room, new Set());
    narrators.get(room).add(socket.id);
  };
  const leaveChannels = () => { for (const name of socket.rooms) if (name !== socket.id) socket.leave(name); };
  const narratorGone = () => { if (isNarrator && narrators.get(myRoom)?.delete(socket.id)) watchRoom(myRoom); };
  socket.data.leaveRoom = () => { leaveChannels(); myRoom = null; myPlayerId = null; isNarrator = false; };

  // المقعد لهذا الاتصال ما دام مسجلاً له الآن: بعد الخروج أو النقل لا يبقى له شيء
  const requirePlayer = () => {
    const p = myRoom && myPlayerId ? myRoom.player(myPlayerId) : null;
    if (!p || !seatSockets.get(p)?.has(socket.id)) throw new Error('هذا الإجراء للاعب من مقعده فقط');
    return myRoom;
  };

  // ما ينقص هذه الصفحة مما لا تحمله الحالة العامة
  const restorePage = (room, p, have) => {
    // [C04][C2][N305] ما لم يصل هذه الصفحة من أسراره. have = أرقام الأسرار الموجودة فيها (صفحة محدَّثة = لا شيء)
    const secrets = secretsOf(room, p.id);
    const has = new Set(Array.isArray(have) ? have : []);
    secrets.forEach(({ info, round }, n) => { if (!has.has(n)) socket.emit('secret', info, { replay: true, round, n }); });
    // إعادة بث عرض الأرشيفي عند إعادة الاتصال — ينجو من تحديث الصفحة
    if (room.archivistOffer && room.archivistOffer.targetId === p.id) {
      const offerer = room.player(room.archivistOffer.offeredById);
      io.to(socket.id).emit('prompt', {
        type: 'archivist_offer',
        from: offerer?.name || '؟',
        archivistId: room.archivistOffer.offeredById
      });
    }
  };

  // المقعد لهذا الاتصال بمفتاح ورمز جديدين، وتُغلق صفحاته السابقة. خطوة واحدة بلا انتظار داخلها:
  // الجديد يُسجَّل قبل إغلاق القديم فلا يُحسب المقعد منقطعاً لحظة واحدة
  const takeSeat = (room, p) => {
    leaveSeat(p.id);
    const old = [...(seatSockets.get(p) || [])].filter((id) => id !== socket.id);
    const issued = issueSeat(p);
    attachSeat(room, p, socket.id);
    old.forEach((id) => seatSockets.get(p).delete(id));
    closePages(old, 'moved');
    enter(room, p.id);
    restorePage(room, p);
    return { playerId: p.id, code: room.code, ...issued, boot: BOOT };
  };

  // نفس طلب الدخول وصل من قبل؟ يعيد مقعده، أو يرفض إن كان المقعد مفتوحاً على هذا الاتصال نفسه (الرد الأول وصل)
  const sameRequest = (attempt, code) => {
    const known = goodAttempt(attempt) ? joinAttempts.get(attemptKey(attempt)) : null;
    if (!known || (code !== undefined && known.room !== findRoom(code))) return null;
    if (seatSockets.get(known.player)?.has(socket.id)) refuse('وصل طلبك من قبل، وأنت في الغرفة', 'repeat');
    return takeSeat(known.room, known.player);
  };
  const newSeat = (room, name, attempt) => {
    const player = room.addPlayer(name.trim(), socket.id);
    leaveSeat();
    attachSeat(room, player, socket.id, true);
    enter(room, player.id);
    rememberAttempt(room, player, attempt);
    return { playerId: player.id, code: room.code, ...issueSeat(player), boot: BOOT };
  };

  // ===== إنشاء/دخول الغرف =====

  socket.on('narrator:create_room', safe(({ mode }) => {
    const code = genCode();
    const room = new GameRoom(code, socket.id, mode); // [توحيد الخرائط] Long فقط (mode يُتجاهل داخلياً)
    rooms.set(code, room);
    leaveSeat();
    enter(room, null, 'narrator');
    const narratorKey = genNarratorKey();
    narratorKeys.set(code, narratorKey);
    return { code, narratorKey, boot: BOOT }; // يصل لمنشئ الغرفة وحده
  }));

  socket.on('player:create_room', safe(({ name, attempt }) => {
    const again = sameRequest(attempt);
    if (again) return again;
    checkName(name);
    const code = genCode();
    const room = new GameRoom(code, null, 'long'); // narratorId is null
    const seat = newSeat(room, name, attempt); // اسم مرفوض لا يترك غرفة فارغة
    rooms.set(code, room);
    return seat;
  }));

  // صاحب الرمز الصحيح يرجع دائماً، ولو كانت شبكته فوق الحد. غيره يمر بالحدود
  socket.on('narrator:reclaim', safe(({ code, key, pending }) => {
    let room = findRoom(code);
    if (!room || !narratorKeyMatches(room.code, key)) {
      room = roomByCode(code);
      if (room.narratorId === null) throw new Error('هذه الغرفة بدون راوي وتلعب تلقائياً');
      guardRecovery(room.code);
      // [D2] كود الغرفة معلن للجميع، فلا يكفي وحده لفتح لوحة الراوي
      wrongSecret(room.code, 'رمز استرجاع الراوي غير صحيح', 'seat');
    }
    room.narratorId = socket.id;
    leaveSeat();
    enter(room, null, 'narrator');
    return { code: room.code, boot: BOOT, settled: settledOf(room, 'N', pending) };
  }));

  socket.on('player:join', safe(({ code, name, attempt }) => {
    const room = roomByCode(code), again = sameRequest(attempt, code);
    if (again) return again;
    if (myRoom === room && seatSockets.get(room.player(myPlayerId))?.has(socket.id)) refuse('أنت في هذه الغرفة بالفعل', 'repeat');
    checkName(name);
    return newSeat(room, name, attempt);
  }));

  socket.on('player:rejoin', safe(({ code, playerId, have, key, pending }) => {
    const room = findRoom(code), p = room?.player(playerId);
    if (room && !p && matches(released.get(room)?.get(playerId), key)) {
      refuse(room.phase === 'lobby' ? 'انتهى حجز مقعدك بعد نصف دقيقة من الانقطاع. انضم من جديد'
        : 'انتهى حجز مقعدك قبل بداية اللعبة، وبدأت بدونك', 'released');
    }
    // [D1] المفتاح يُفحص قبل أي تغيير أو إرسال. صاحبه يرجع دائماً، وغيره يمر بالحدود.
    // نفس الرد سواء كان اللاعب غير موجود أو المفتاح خاطئاً
    if (!p || !matches(seatAuth.get(p)?.key, key)) {
      const found = roomByCode(code);
      guardRecovery(found.code);
      wrongSecret(found.code, 'لا يمكن الرجوع إلى هذا المقعد من هنا', 'seat');
    }
    seatAuth.get(p).used = null; // المفتاح وصل صاحبه: لا إعادة بعده
    forgetAttempt(p);
    leaveSeat(playerId);
    attachSeat(room, p, socket.id);
    enter(room, playerId);
    restorePage(room, p, have);
    return { playerId, boot: BOOT, settled: settledOf(room, p.id, pending) };
  }));

  // شاشة عرض مشتركة (تلفزيون/شاشة كبيرة) - ترى الحالة العامة فقط
  socket.on('display:join', safe(({ code }) => {
    const room = roomByCode(code);
    leaveSeat();
    enter(room, null, 'display'); // [E3] صلاحية الراوي لا تنتقل إلى غرفة أخرى
    return { code: room.code, boot: BOOT };
  }));

  // نقل المقعد إلى هذا الجهاز برمز رجوع [ف31]: أول طالب يبطل الرمز على غيره
  socket.on('player:recover', safe(({ code, recovery, attempt }) => {
    // خلف وسيط غير معروف يستهلك شخص واحد حد أكواد الغرف عن الجميع، ولا يجوز أن يمنع رجوع صاحب مقعد.
    // عندها لا نقول هل الغرفة موجودة: كود الغرفة الخاطئ = رمز خاطئ، بنفس الرد ونفس العدّ
    const quiet = net.shared && roomTries.count(connKey) < C.ROOM_TRIES.connection && over(roomTries, C.ROOM_TRIES);
    const room = quiet ? findRoom(code) : roomByCode(code);
    guardRecovery(code);
    const found = room && seatByRecovery(room, recovery, attempt);
    if (!found) wrongSecret(code, 'رمز الرجوع غير صحيح أو انتهت صلاحيته', 'recovery');
    const p = found.player;
    // المتصفح يسلّم الطلب نفسه مرتين أحياناً. على نفس الاتصال وصل الرد الأول، فمفتاح ثانٍ يُبطل ما حفظته الصفحة
    if (found.repeat && seatSockets.get(p)?.has(socket.id)) refuse('مقعدك مفتوح في هذه الصفحة', 'repeat');
    forgetAttempt(p);
    const seat = takeSeat(room, p);
    seatAuth.get(p).used = found.used;
    return seat;
  }));

  // صاحب المقعد أضاع رمزه: رمز جديد بطلب صريح منه، والقديم يبطل
  socket.on('player:new_recovery_code', safe(() => {
    const room = requirePlayer(), a = seatAuth.get(room.player(myPlayerId));
    if (room.phase === 'game_over') throw new Error('انتهت اللعبة ولا حاجة لرمز رجوع');
    const recoveryCode = newRecoveryCode();
    a.recovery = secretOf(recoveryCode);
    a.recoveryNo += 1;
    a.used = null;
    return { recoveryCode, recoveryNo: a.recoveryNo };
  }));

  // الراوي تأكد من الشخص خارج اللعبة: رمز لمقعد منقطع، يصل هذه اللوحة وحدها. طلب ثانٍ يبطل الأول
  socket.on('narrator:issue_recovery', safe(({ playerId }) => {
    requireNarrator();
    const room = requireRoom(), p = room.player(playerId);
    if (!p || !seatAuth.has(p)) throw new Error('لاعب غير معروف');
    if (room.phase === 'game_over') throw new Error('انتهت اللعبة ولا حاجة لرمز رجوع');
    if (p.connected) throw new Error('هذا اللاعب متصل الآن ولا يحتاج رمزاً');
    const recoveryCode = newRecoveryCode();
    seatAuth.get(p).guest = { code: secretOf(recoveryCode), until: Date.now() + C.NARRATOR_CODE_MS };
    socket.to(`narrator:${room.code}`).emit('recovery_void', { playerId });
    return { recoveryCode, expiresIn: Math.round(C.NARRATOR_CODE_MS / 1000) };
  }));

  // الراوي خرج من لوحته بالزر: تنتهي صلاحيته هنا ورموزه معها
  socket.on('narrator:leave', safe(() => {
    requireNarrator();
    dropNarratorCodes(myRoom);
    narratorGone();
    socket.data.leaveRoom();
  }));

  // خروج صريح: ينتهي المقعد في كل صفحات هذا المتصفح ويبطل مفتاحه، ويبدأ الغياب العادي.
  // إغلاق صفحة أو تحديثها ليس خروجاً ولا يمر من هنا
  socket.on('player:logout', safe(() => {
    const room = requirePlayer(), p = room.player(myPlayerId), pages = [...seatSockets.get(p)];
    forgetAttempt(p);
    Object.assign(seatAuth.get(p), { key: null, used: null }); // رمز الرجوع الشخصي يبقى صالحاً
    pages.forEach((id) => detachSeat(room, p, id, true));
    closePages(pages, 'logout');
  }));

  // ===== سير اللعبة =====

  const requireNarrator = () => { if (!isNarrator) throw new Error('للراوي فقط'); };
  const requireRoom = () => { if (!myRoom) throw new Error('لست في غرفة'); return myRoom; };

  const narrate = (event, action) => socket.on(event, safe((payload) => {
    requireNarrator();
    const room = requireRoom();
    return once(room, 'N', payload.aid, () => { action(room, payload); });
  }));
  narrate('narrator:start_game', (room) => room.start());
  narrate('narrator:finish_gathering', (room) => room.finishGathering());

  // [D4] حركة لاعب من مقعده. الأسرار تُسلَّم لأصحابها، والرد لصاحب الحركة فيه ما تحتاجه صفحته فقط:
  // نتيجة اللعبة نفسها قد تحوي هوية قائد الطائفة أو أوراق غيره، فلا تُعاد أبداً
  const reply = (room, result) => {
    deliverResult(room, result);
    return { notice: result?.notice, needsDecision: result?.needsDecision };
  };
  const play = (event, action) => socket.on(event, safe((payload) => {
    const room = requirePlayer();
    return once(room, myPlayerId, payload.aid, () => reply(room, action(room, payload)));
  }));
  // كشف القبضات والحسم: القبطان، أو الراوي
  const settle = (event, action) => socket.on(event, safe(({ aid }) => {
    const room = isNarrator ? requireRoom() : requirePlayer();
    return once(room, isNarrator ? 'N' : myPlayerId, aid, () => {
      if (myPlayerId !== room.captainId && !isNarrator) throw new Error('فقط القبطان أو الراوي');
      return reply(room, action(room));
    });
  }));

  play('player:toggle_ready', (room) => room.toggleReady(myPlayerId));

  play('captain:appoint', (room, { ltId, navId }) => room.appointTeam(myPlayerId, ltId, navId));
  play('player:commit_guns', (room, { count, vote }) => room.commitGuns(myPlayerId, count, vote));
  settle('captain:reveal_mutiny', (room) => room.revealMutiny());
  settle('captain:resolve_mutiny', (room) => room.resolveMutinyOutcome());
  play('captain:resolve_tie', (room, { dropId }) => room.resolveTieDrop(myPlayerId, dropId));

  play('captain:choose_card', (room, { keepIndex }) => room.captainChoose(myPlayerId, keepIndex));
  play('lt:choose_card', (room, { keepIndex }) => room.lieutenantChoose(myPlayerId, keepIndex));
  play('navigator:choose_card', (room, { keepIndex, discardIndex }) =>
    room.navigatorChoose(myPlayerId, keepIndex === undefined && Number.isInteger(discardIndex) ? 1 - discardIndex : keepIndex));
  play('navigator:deny_command', (room) => room.denyCommand(myPlayerId));
  play('captain:emergency_navigator', (room, { navId }) => room.setEmergencyNavigator(myPlayerId, navId));

  play('captain:map_action', (room, { targetId }) => room.resolveMapAction(myPlayerId, targetId));
  play('captain:mermaid', (room, { targetId }) => room.resolveMermaid(myPlayerId, targetId));
  play('captain:telescope_pick', (room, { targetId }) => room.telescopePickPlayer(myPlayerId, targetId));
  play('player:telescope_decide', (room, { discard }) => room.telescopeDecide(myPlayerId, discard));

  play('cult:distribute_guns', (room, { allocations }) => room.cultDistributeGuns(myPlayerId, allocations));
  play('cult:convert', (room, { targetId }) => room.cultConvert(myPlayerId, targetId));
  play('cult:ack', (room) => room.cultAckCabinSearch(myPlayerId)); // [إصلاح #11]
  play('cult:skip', (room) => room.cultSkipRitual(myPlayerId));

  play('character:activate', (room, payload) => room.activateCharacter(myPlayerId, payload));
  play('character:skip_decision', (room, { q }) => room.skipCharacterDecision(myPlayerId, false, q));
  play('archivist:respond', (room, { accept }) => room.archivistRespond(myPlayerId, accept));

  // ===== أدوات الراوي =====

  narrate('narrator:override', (room, { action, payload }) =>
    room.narratorOverride(action, payload && typeof payload === 'object' ? payload : {}));

  socket.on('disconnect', (reason) => {
    narratorGone();
    // إغلاق أو تحديث الصفحة يغلق الاتصال بوضوح؛ انقطاع الشبكة ينتهي عادةً بـ ping timeout
    leaveSeat(null, reason === 'transport close' || reason === 'client namespace disconnect');
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🐙 Feed the Kraken server on :${PORT}`));
