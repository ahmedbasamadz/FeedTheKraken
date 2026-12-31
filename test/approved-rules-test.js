// ============================================
// قواعد معتمدة من docs/APPROVED_RULES.md على محرك اللعبة مباشرة
// بلا سيرفر، وبلا عشوائية في النتيجة، وبلا أي لعبة كاملة: كل فحص يبني لحظة واحدة ويفحصها
// التشغيل: node test/approved-rules-test.js
// ============================================
const assert = require('assert');
const { GameRoom, PHASES } = require('../server/game/GameRoom');
const C = require('../server/game/constants');

console.log = ((log) => (...a) => { if (!String(a[0]).startsWith('[GUNS]')) log(...a); })(console.log);

const F = C.FACTIONS;
const FACTIONS = [F.SAILOR, F.SAILOR, F.PIRATE, F.SAILOR, F.CULT_LEADER, F.PIRATE, F.SAILOR, F.PIRATE, F.SAILOR, F.PIRATE, F.SAILOR];
// بطاقات لا تُسأل بعد التعيين ولا بعد الكشف، إلا ما يطلبه الفحص
const CARDS = ['mentor', 'gunslinger', 'gunsmith', 'lookout', 'kleptomaniac', 'herbalist', 'consultant', 'smuggler', 'archivist', 'spiritualist', 'captain'];

/** غرفة في بداية جولة: p0 قبطان، ولكل لاعب 3 مسدسات */
function table(n = 7, { cards = {}, factions = {} } = {}) {
  const room = new GameRoom('TEST', 'narrator');
  for (let i = 0; i < n; i++) room.addPlayer(`لاعب ${i}`, `s${i}`);
  room.players.forEach((p, i) => {
    p.id = `p${i}`;
    p.faction = p.originalFaction = factions[i] || FACTIONS[i];
    p.character = { id: cards[i] || CARDS[i], revealed: !cards[i], gunsmithActive: false };
    p.guns = C.STARTING_GUNS;
  });
  room.generalSupply = C.TOTAL_GUNS - n * C.STARTING_GUNS;
  room.startingPlayerCount = n;
  room.drawPile = C.buildLongJourneyDeck();
  room.captainId = 'p0';
  room.phase = PHASES.APPOINT;
  return room;
}
/** القبطان عيّن p1 وp2 وبدأ التصويت */
function vote(...args) { const room = table(...args); room.appointTeam('p0', 'p1', 'p2'); return room; }
/** الكل صوّت بصفر إلا من ذُكر، ثم كُشفت القبضات */
function reveal(room, votes = {}) {
  for (const p of room.players.slice(1)) room.commitGuns(p.id, votes[p.id] || 0);
  room.revealMutiny();
  return room;
}
/** مراسم تحويل مفتوحة */
function conversion(n, factions = {}, examined = []) {
  const room = table(n, { factions });
  for (const i of examined) room.players[i].examined = true;
  room.phase = PHASES.CULT_RITUAL;
  room.pending = { type: 'cult_ritual', ritual: C.CULT_RITUALS.CONVERSION };
  return room;
}
const guns = (room) => room.players.reduce((sum, p) => sum + p.guns, room.generalSupply);
/** رفض مقصود برسالة عربية، لا عطل في الكود */
const refused = (fn) => {
  try { fn(); } catch (e) { assert(/[\u0600-\u06FF]/.test(e.message), `عطل وليس رفضاً: ${e.message}`); return e.message; }
  throw new Error('قُبل، والمفروض يُرفض');
};
/** ما لا يجوز أن يتغيّر بعد طلب مرفوض */
const plain = (_, v) => (v instanceof Set || v instanceof Map ? [...v] : v);
const picture = (room) => JSON.stringify(room, plain);
/** كل ما يصل الجميع وشاشة العرض، بلا أوقات السجل */
const everybody = (room) => JSON.stringify([room.publicState(), room.screenState()], (key, v) => (key === 't' ? undefined : v));
const unchanged = (room, fn) => { const before = picture(room), why = refused(fn); assert.strictEqual(picture(room), before, 'الطلب المرفوض غيّر شيئاً'); return why; };

let failed = 0;
function test(name, fn) {
  try { fn(); console.log(`✓ ${name}`); } catch (e) { failed++; console.log(`✗ ${name}\n    ${e.message}`); }
}

test('الأساس: من 5 إلى 11 لاعباً، 40 مسدساً، 23 ورقة', () => {
  assert.strictEqual(C.TOTAL_GUNS, 40);
  assert.strictEqual(C.buildLongJourneyDeck().length, 23);
  for (let n = 6; n <= 11; n++) {
    const team = C.TEAM_COMPOSITIONS[n];
    assert.strictEqual(team.sailor + team.pirate + team.cult_leader + team.cultist, n);
  }
  const four = new GameRoom('TEST', 'narrator');
  for (let i = 0; i < 4; i++) four.addPlayer(`لاعب ${i}`, `s${i}`);
  refused(() => four.start());
  const full = new GameRoom('TEST', 'narrator');
  for (let i = 0; i < 11; i++) full.addPlayer(`لاعب ${i}`, `s${i}`);
  refused(() => full.addPlayer('لاعب 11', 's11'));
  assert.strictEqual(full.players.length, 11);
});

test('الأساس: بعد التوزيع لأي عدد من 5 إلى 11 يبقى المجموع 40 و23، ولكل لاعب بطاقة مختلفة', () => {
  for (let n = 5; n <= 11; n++) {
    const room = new GameRoom('TEST', 'narrator');
    for (let i = 0; i < n; i++) room.addPlayer(`لاعب ${i}`, `s${i}`);
    room.start();
    const count = (faction) => room.players.filter((p) => p.faction === faction).length;
    assert.strictEqual(guns(room), 40);
    assert(room.players.every((p) => p.guns === 3));
    assert.strictEqual(room.drawPile.length + room.discardPile.length, 23);
    assert.strictEqual(new Set(room.players.map((p) => p.character.id)).size, n);
    assert.strictEqual(count(F.CULT_LEADER), 1);
    assert.strictEqual(count(F.CULTIST), n === 11 ? 1 : 0);
  }
});

test('القرار 19 وف19: نفس الاسم يُرفض ولو اختلفت المسافات أو حالة الأحرف أو الترميز أو الحروف الخفية', () => {
  const room = new GameRoom('TEST', 'narrator');
  for (const name of ['عبد الله', 'Omar', 'أحمد']) room.addPlayer(name, 's');
  const twins = ['عبدالله', ' عبد  الله ', 'عبد\u200cالله', 'OMAR', 'O\u200bmar', '\u200fOmar', 'أحمد'.normalize('NFD'), 'أح\u200dمد'];
  for (const name of twins) refused(() => room.addPlayer(name, 's'));
  assert.strictEqual(room.players.length, 3);
});

test('ف19: الإملاء المختلف فعلاً أسماء مختلفة، والاسم يبقى كما كُتب', () => {
  const names = ['أحمد', 'احمد', 'إحمد', 'آحمد', 'فاطمة', 'فاطمه', 'على', 'علي', 'مؤمن', 'مومن', 'عبد\u200cالله'];
  const room = new GameRoom('TEST', 'narrator');
  for (const name of names) room.addPlayer(name, 's');
  assert.deepStrictEqual(room.players.map((p) => p.name), names);
});

test('القرار 6: التصويت مرة واحدة ولا يتغيّر', () => {
  const room = vote();
  room.commitGuns('p1', 2);
  unchanged(room, () => room.commitGuns('p1', 0));
  assert.strictEqual(room.mutiny.commitments.get('p1'), 2);
});

test('القرار 15: قبل الكشف لا يعرف الباقون ولا شاشة العرض كم في القبضة', () => {
  const rooms = [3, 0].map((n) => { const room = vote(); room.commitGuns('p1', n); return room; });
  const seen = rooms.map((room) => everybody(room) + JSON.stringify(['p0', 'p2', 'p3'].map((id) => room.privateState(id))));
  assert.strictEqual(seen[0], seen[1]);
  assert.deepStrictEqual(rooms.map((room) => room.privateState('p1').vote.mine), [3, 0]);
});

test('القرار 15 وف14: بطاقة تنقل مسدساً أثناء التصويت تُعلن فوراً، والأرصدة المعروضة تتغيّر بعد التسوية', () => {
  const room = vote(7, { cards: { 3: 'gunslinger' } });
  const shown = () => [room.publicState().players[3].guns, room.publicState().generalSupply, room.screenState().players[3].guns];
  const before = shown();
  room.activateCharacter('p3');
  assert.strictEqual(room.player('p3').guns, 5); // المسلّح ياخذ مسدسين من الاحتياطي
  assert.strictEqual(room.publicState().players[3].characterRevealed, 'gunslinger');
  assert.deepStrictEqual(shown(), before);
  reveal(room, { p1: 3 }).resolveMutinyOutcome();
  assert.deepStrictEqual(shown(), [5, before[1] - 2 + 3, 5]);
  assert.strictEqual(guns(room), 40);
});

test('القرار 5 وف9: مع المُعادِل مسدس واحد من كل الطرق، ومن وصل حدّه يُرفض والبطاقة تبقى', () => {
  const room = vote(7, { cards: { 3: 'instigator', 4: 'equalizer' } });
  room.activateCharacter('p4');
  refused(() => room.commitGuns('p1', 2));
  reveal(room, { p1: 1 });
  unchanged(room, () => room.activateCharacter('p3', { targetId: 'p1' }));
  assert.strictEqual(room.player('p3').character.revealed, false);
  room.activateCharacter('p3', { targetId: 'p2' });
  assert.strictEqual(room.mutiny.commitments.get('p2'), 1);
  assert.strictEqual(guns(room), 40);
});

test('الإغلاق 1: المحرّك الخفي يختار نفسه، ويظهر مرة واحدة، ويُضاف كل ما بقي له، والمجموع 40 بعد التسوية', () => {
  const room = reveal(vote(7, { cards: { 3: 'instigator' } }), { p3: 1 });
  const { usable, first } = room.privateState('p3').yourCardNow;
  assert(usable);
  assert.strictEqual(first.filter((id) => id === 'p3').length, 1);
  room.activateCharacter('p3', { targetId: 'p3' });
  assert.strictEqual(room.mutiny.commitments.get('p3'), 3);
  room.resolveMutinyOutcome();
  assert.strictEqual(room.captainId, 'p3');
  assert.strictEqual(room.player('p3').guns, 0);
  assert.strictEqual(guns(room), 40);
});

test('الإغلاق 1: القبطان لا يُختار ولو البطاقة معه، ومن ليس عنده مسدس حر لا يُختار', () => {
  const captain = reveal(vote(7, { cards: { 0: 'instigator' } }));
  assert(!captain.privateState('p0').yourCardNow.first.includes('p0'));
  unchanged(captain, () => captain.activateCharacter('p0', { targetId: 'p0' }));
  const spent = reveal(vote(7, { cards: { 3: 'instigator' } }), { p3: 3 });
  assert(!spent.privateState('p3').yourCardNow.first.includes('p3'));
  unchanged(spent, () => spent.activateCharacter('p3', { targetId: 'p3' }));
});

test('الإغلاق 2: في لعبة 11 لا يفرّق القائد بين العضو الأصلي المخفي ولاعب عادي', () => {
  const everybodyElse = [0, 1, 2, 5, 6, 7, 8, 9, 10];
  for (const examined of [[], everybodyElse]) { // بين كثيرين، ثم وهو الوحيد الباقي
    const [hidden, ordinary] = [F.CULTIST, F.SAILOR].map((faction) => conversion(11, { 3: faction }, examined));
    const view = (room) => everybody(room) + JSON.stringify([room.privateState('p4'), room.privateState('p6')]);
    assert.strictEqual(view(hidden), view(ordinary));
    assert(hidden.privateState('p4').convertTargets.includes('p3'));
    assert.strictEqual(refused(() => hidden.cultSkipRitual('p4')), refused(() => ordinary.cultSkipRitual('p4')));
    const members = hidden.players.filter((p) => p.faction === F.CULTIST).length;
    const [a, b] = [hidden, ordinary].map((room) => room.cultConvert('p4', 'p3'));
    assert.deepStrictEqual(a, b);
    assert.strictEqual(hidden.players.filter((p) => p.faction === F.CULTIST).length, members);
    assert.strictEqual(view(hidden), view(ordinary));
    assert.strictEqual(hidden.pending, null);
    assert.deepStrictEqual(hidden.privateState('p4').knownCultists.map((q) => q.id), ['p3']);
    assert.strictEqual(hidden.privateState('p3').knownCultLeader, hidden.player('p4').name);
  }
});

test('الإغلاق 2: القائد منقطع والعضو المخفي هو الوحيد الباقي: السيرفر يختاره مثل غيره، والكل يشوف نفس الشيء', () => {
  const [hidden, ordinary] = [F.CULTIST, F.SAILOR].map((faction) => {
    const room = conversion(11, { 3: faction }, [0, 1, 2, 5, 6, 7, 8, 9, 10]);
    Object.assign(room.player('p4'), { connected: false, graceOver: true });
    room.runOfflineFallbacks();
    return room;
  });
  for (const room of [hidden, ordinary]) assert.deepStrictEqual(room.player('p4').knownCultists.map((q) => q.id), ['p3']);
  assert.strictEqual(everybody(hidden), everybody(ordinary));
});

test('القرار 18 والإغلاق 2: من يعرفه القائد أو خضع لفحص خارج القائمة، والتخطي مسموح فقط إذا ما بقي أحد', () => {
  const room = conversion(7, {}, [0, 1, 2, 5, 6]);
  unchanged(room, () => room.cultSkipRitual('p4'));
  room.cultConvert('p4', 'p3');
  room.phase = PHASES.CULT_RITUAL;
  room.pending = { type: 'cult_ritual', ritual: C.CULT_RITUALS.CONVERSION };
  assert.deepStrictEqual(room.privateState('p4').convertTargets, []);
  unchanged(room, () => room.cultConvert('p4', 'p3'));
  room.cultSkipRitual('p4');
  const log = room.publicState().log.map((l) => l.msg);
  assert(log.includes('انتهت المراسم') && !log.some((msg) => msg.includes('تخطّى')));
});

test('السفينة: الراوي ما ينقلها إلى خانة فوز، والرفض يذكر زر إنهاء اللعبة ولا يغيّر شيئاً', () => {
  const byNumber = (room, num) => Object.keys(room.map).find((id) => room.map[id].num === num);
  let tried = 0;
  for (const num of [22, 25, 26, 28, 29, 30, 31]) {
    const room = table(), win = byNumber(room, num);
    for (const from of Object.keys(room.map).filter((id) => Object.values(room.map[id].exits).includes(win))) {
      room.shipHex = from;
      assert(unchanged(room, () => room.narratorOverride('move_ship', { hexId: win })).includes('إنهاء اللعبة بنتيجة'));
      tried++;
    }
  }
  assert(tried >= 7);
});

test('القرار 14: الكل يعرف أن اللعبة تنتظر بطاقة، والراوي وحده يعرف من', () => {
  const [a, b] = [{ 3: 'equalizer', 5: 'lookout' }, { 3: 'lookout', 5: 'equalizer' }].map((cards) => vote(7, { cards }));
  for (const room of [a, b]) assert.deepStrictEqual(room.publicState().pausedForCharacters, { waiting: true });
  const seen = (room) => everybody(room) + JSON.stringify(room.privateState('p6'));
  assert.strictEqual(seen(a), seen(b));
  assert.deepStrictEqual(a.narratorState().pausedForCharacters.pendingPlayers.map((p) => p.id), ['p3']);
});

test('ف37: شاشة العرض لا يصلها من المنقطع', () => {
  const [on, off] = [true, false].map((connected) => { const room = table(); room.players[3].connected = connected; return room; });
  assert.strictEqual(JSON.stringify(on.screenState().players), JSON.stringify(off.screenState().players));
  assert(!('connected' in off.screenState().players[3]));
  // السيرفر تصرّف بدل القبطان المنقطع: يُكتب للاعبين، ولا يصل شاشة العرض
  const acted = table();
  Object.assign(acted.player('p0'), { connected: false, graceOver: true });
  acted.runOfflineFallbacks();
  assert(acted.publicState().log.some((l) => l.msg.includes('المنقطع')), 'لم يتصرّف السيرفر');
  assert(!JSON.stringify(acted.screenState()).includes('منقطع'));
  assert(acted.screenState().log.every((l) => l.msg), 'سطر فارغ يدل على شيء محذوف');
});

test('ف1 وص1 وف37: القبطان المنقطع على خانة الكراكن يُستبعد بدون فوز الطائفة، وشاشة العرض ما تذكر الانقطاع', () => {
  const room = table(7, { factions: { 0: F.CULT_LEADER, 4: F.SAILOR } });
  const card = { color: C.COLORS.RED, action: C.NAV_ACTIONS.DRUNK };
  room.phase = PHASES.MAP_ACTION;
  room.nav = { captainCards: [], ltCards: [], logbook: [], played: card, sailed: { captain: 'p0', lieutenant: 'p1', navigator: 'p2' } };
  room.pending = { type: 'map_action', action: C.MAP_ACTIONS.FEED_THE_KRAKEN, hexId: room.shipHex, card };
  Object.assign(room.player('p0'), { connected: false, graceOver: true });
  const results = room.runOfflineFallbacks();
  assert.strictEqual(room.player('p0').eliminated, 'kraken');
  assert.strictEqual(room.players.filter((p) => !p.alive).length, 1);
  assert.strictEqual(room.winner, null);
  assert(room.captainId !== 'p0' && room.player(room.captainId).alive);
  assert.strictEqual(guns(room), 40);
  const notice = results.find((r) => r.public?.type === 'kraken').public;
  assert(notice.message.includes('المنقطع') && !notice.screen.includes('منقطع'));
  assert(room.publicState().log.some((l) => l.msg.includes('المنقطع')));
  assert(room.screenState().log.some((l) => l.msg.includes('للكراكن')));
  assert(!JSON.stringify(room.screenState()).includes('منقطع'));
});

console.log(failed ? `\n✗ فشل ${failed}` : '\n✅ كل فحوص هذا الملف نجحت. ألعاب كاملة: 0');
process.exit(failed ? 1 : 0);
