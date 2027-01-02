// أي مشهد ينلعب ومتى. نفس الملف على جوال اللاعب والشاشة والراوي، فالكل يشوف نفس المشهد بنفس البيانات.
// السيرفر يرسل الحالة كاملة، فالحدث يطلع من الفرق بين حالتين. كل اللي هنا من المعلن للكل: ما يقرأ you ولا narrator.
// المشهد شكل بس: ما يرسل شيء، وما يوقف أحد، والصفحة تشتغل بدونه.
const FTKScenes = (() => {
  const PLACE = {cabin_search: 'تفتيش غرفة', flogging: 'الجلد', off_with_tongue: 'قطع اللسان', feed_the_kraken: 'إطعام الكراكن'};
  const CARD = {drunk: 'سُكر', mermaid: 'حورية', telescope: 'تلسكوب', armed: 'تسليح', disarmed: 'نزع سلاح', cult_uprising: 'نهوض الطائفة'};
  const NEAR = {PIRATE_VICTORY: 'pirate', SAILOR_VICTORY: 'sailor', CULT_VICTORY: 'cult'};
  const WAIT = 25000;   // مشهد طال انتظاره ورا غيره ما عاد له معنى: تطلع نافذته
  const ar = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  const nameOf = (S, id) => S.players.find(p => p.id === id)?.name || '';
  const row = hex => Number(/^h(\d+)_/.exec(hex)?.[1] || 7);

  // أسماء اللاعبين في إعلان السيرفر بترتيبها. الأطول أول، عشان «سعود» ما تنقرا داخل «أبو سعود»
  function namesIn(S, text = ''){
    const out = [], all = S.players.map(p => p.name).sort((a, b) => b.length - a.length), edge = c => !c || /[\s():،]/.test(c);
    for(let i = text.indexOf(':') + 1; i < text.length; i++){ const n = all.find(n => text.startsWith(n, i) && edge(text[i - 1]) && edge(text[i + n.length])); if(n){ out.push(n); i += n.length - 1; } }
    return out;
  }
  // أسطر السجل المعلن اللي جت بعد الحالة اللي قبل
  function news(a, b){
    const last = a.log?.at(-1), log = b.log || []; if(!last) return log;
    for(let i = log.length; i--;) if(log[i].t === last.t && log[i].msg === last.msg) return log.slice(i + 1);
    return [];
  }
  // الفوز من هنا؟ خانة أكثر من سهم فيها يطلع للفوز هي خانة نهاية، والوصول لها ينهي اللعبة
  function winAt(S, to){
    if(NEAR[to]) return to;
    const ways = Object.values(S.hexes?.[to]?.exits || {});
    return Object.keys(NEAR).find(v => ways.filter(w => w === v).length > 1) || null;
  }
  function near(S){
    const ex = S.hexes?.[S.shipHex]?.exits, all = ex ? [...new Set(['yellow', 'red', 'blue'].map(c => winAt(S, ex[c])).filter(Boolean))] : [];
    return all.length ? NEAR[all.length > 1 && all.includes('CULT_VICTORY') ? 'CULT_VICTORY' : all[0]] : null;   // النص: الثلاثة قدامه، والكراكن هو اللي بوجهه
  }
  const sail = (S, from, to, round, fresh) => ({from, ...(to && S.hexes?.[to] ? {to} : {}), dir: S.lastPlayedCard.color, who: /^ملاح طوارئ/.test(S.lastPlayedCard.navigatorName) ? 'الملّاح' : S.lastPlayedCard.navigatorName,
    round: ar(round), place: fresh && PLACE[S.hexes?.[to]?.action] || '', card: CARD[S.lastPlayedCard.action] || '', depth: to && S.hexes?.[to] ? (row(to) - 1) / 6 : 1});

  // سبب الفوز من السيرفر. وصول السفينة هو الأصل، وغيره يتقال مثل ما هو
  const arrived = S => !S.winReason || /^وصل/.test(S.winReason);
  const whyWon = S => arrived(S) ? {SAILOR_VICTORY: 'وصلت السفينة للماء الأزرق', PIRATE_VICTORY: 'وصلت السفينة لخليج القرمز', CULT_VICTORY: 'وصلت السفينة للكراكن'}[S.winner] : /أتباع الطائفة/.test(S.winReason) ? 'الكراكن أكل زعيمها' : S.winReason === 'قرار الراوي' ? 'الراوي أنهى اللعبة' : S.winReason;

  const board = S => ({win: S.winner, why: whyWon(S), list: S.players.map(p => ({n: p.name, f: p.faction, ...(p.characterRevealed ? {img: `/cards/${p.characterRevealed}.png`} : {})}))});

  // وش صار بين الحالتين، بترتيب وقوعه
  function between(a, b){
    const out = [], add = (name, data, key, of) => out.push({name, data, id: `${b.code}:${name}:${key}`, of});
    const was = new Map(a.players.map(p => [p.id, p])), card = b.lastActivatedCharacter, nav = b.lastPlayedCard, m = b.lastMutiny;
    if(a.phase === 'pirate_gathering' && b.phase !== a.phase && b.phase !== 'lobby' && !b.winner) add('start', {count: b.players.length, captain: nameOf(b, b.captainId)}, 1);
    if(card && card.timestamp !== a.lastActivatedCharacter?.timestamp) add('card', {who: card.playerName, card: card.characterNameAr, img: `/cards/${card.characterId}.png`, on: namesIn(b, card.targetText).slice(0, card.characterId === 'spiritualist' ? 2 : 9)}, card.timestamp);
    if(b.mutinyRevealed && (!a.mutinyRevealed || a.voteNo !== b.voteNo)){
      const votes = Object.entries(b.mutinyRevealed).filter(([, n]) => n > 0).map(([id, n]) => [nameOf(b, id), n * (b.doubledIds?.includes(id) ? 2 : 1)]);
      if(votes.length) add('mutinyTable', {old: nameOf(b, b.captainId), now: null, need: b.mutinyThreshold, votes}, b.voteNo);
    }
    // نجح التمرد وما فيه أحد ينفع قبطان: المشهد ما عنده كلام لهالحالة، فتطلع النافذة
    if(m && m.no !== a.lastMutiny?.no && m.success === (m.captainId !== m.previousCaptainId))
      add('mutinyResult', {old: nameOf(b, m.previousCaptainId), now: m.success ? nameOf(b, m.captainId) : null, need: m.threshold, votes: m.rows.filter(r => r.score > 0).map(r => [nameOf(b, r.id), r.score])}, m.no);
    const fell = how => { for(const p of b.players) if(!p.alive && was.get(p.id)?.alive && p.eliminated === how) add(how === 'kraken' ? 'feed' : 'jump', {who: p.name, ...(how === 'kraken' ? {leader: b.winner === 'CULT_VICTORY' && p.faction === 'cult_leader'} : {})}, `${p.id}:${b.now}`, p.id); };
    fell('overboard');   // قفز الملّاح، وبعده غيره يحرّك السفينة
    // من الورقة، مو من مكان السفينة: الراوي يقدر ينقلها بدون ورقة، والطلعة للفوز ما تغيّر الخانة
    if(nav && nav.timestamp !== a.lastPlayedCard?.timestamp){
      const moved = b.shipHex !== a.shipHex;
      add('sail', sail(b, a.shipHex, moved ? b.shipHex : null, a.round, !a.usedMapActions?.includes(b.shipHex)), nav.timestamp);
      const n = moved && !b.winner && near(b); if(n) add('lastStep', {near: n}, nav.timestamp);
    }
    for(const hex of (b.usedMapActions || []).filter(h => !a.usedMapActions?.includes(h))) if(b.hexes?.[hex]?.action === 'cabin_search'){
      const who = b.players.map(p => p.name).find(n => news(a, b).some(l => l.msg === `Cabin Search على ${n}`)); if(who) add('cabin', {who}, hex, who);
    }
    for(const p of b.players){
      const q = was.get(p.id); if(!q) continue;
      if(p.floggingResult && p.floggingResult !== q.floggingResult) add('flog', {who: p.name, not: p.floggingResult}, `${p.id}:${b.now}`, p.id);
      if(p.tongueCut && !q.tongueCut) add('tongue', {who: p.name}, `${p.id}:${b.now}`, p.id);
    }
    fell('kraken');
    if(b.cultRitualsLeft < a.cultRitualsLeft) add('ritual', {}, b.cultRitualsLeft);
    // الفرق تجي من السيرفر بعد النهاية بس. وصلت السفينة: مشهد الوصول ثم الفضيحة. غير كذا الفضيحة بس، فما نقول «وصلت» وهي ما وصلت
    if(b.winner && !a.winner) add('ending', {...board(b), skipWin: !arrived(b)}, 'end');
    return out;
  }

  let prev = null, skew = Infinity, line = Promise.resolve(), gen = 0, left = 0, skipAt = 0, startAt = 0;
  const after = [];   // كلام ينتظر لين تخلص المشاهد
  // أول حالة بعد فتح الصفحة أو رجوع النت: خط البداية بس
  function next(S){
    const a = prev; prev = S;
    skew = Math.min(skew, performance.now() - S.now);   // عدّاد الصفحة، فتغيير ساعة الجوال ما يأثر
    return a && a.code === S.code ? between(a, S) : [];
  }
  // الدور هنا، مو في ملف المشاهد. يرجع 'done' لو انعرض، وأي شيء غيره يعني اعرض النافذة
  function play(e){
    if(!window.Scenes || !play.on) return Promise.resolve('off');
    const g = gen, at = performance.now(), age = prev ? Math.max(0, performance.now() - prev.now - skew) : 0;   // كم تأخرت الحالة في الطريق
    left++;
    const run = line.then(() => e.off || g !== gen || (!['cabinResult', 'ending'].includes(e.name) && performance.now() - at > WAIT) ? 'dropped' : (startAt = performance.now(), Scenes.play(e.name, e.data, e.id ? {id: e.id, age} : {}))).catch(() => 'dropped').finally(() => { if(!--left) setTimeout(() => { while(!left && after.length) after.shift()(); }); });
    line = run; return run;
  }
  // آخر حركة من السجل المعلن نفسه، فتطلع صح حتى بعد تحديث الصفحة
  function last(S){
    const m = S.lastPlayedCard && [...(S.log || [])].reverse().map(l => /^كُشفت ورقة \w+ \(\w+\) — (\S+) → (\S+)$/.exec(l.msg)).find(Boolean); if(!m) return null;
    return {name: 'sail', data: sail(S, m[1], m[2], ['map_action', 'card_action', 'cult_ritual', 'game_over'].includes(S.phase) ? S.round : S.round - 1, true)};
  }
  // ضغط ورا بعض: ما يتخطّى المشهد اللي بعده، وما يطيح على «لعبة جديدة» واللوحة توها طلعت
  document.addEventListener('click', ev => {
    const n = ev.timeStamp, quick = n - Math.max(skipAt, startAt) < 500; skipAt = n;
    const btns = ev.target.closest?.('.scn .acts'); if((quick && (btns || ev.target.closest?.('.scn .skip'))) || (btns && n - (btns.dataset.at || 0) < 500)){ ev.stopPropagation(); ev.preventDefault(); }
  }, true);
  return {
    next, play, last, namesIn, whyWon, board,
    get busy(){ return left > 0; },
    idle(fn){ left ? after.push(fn) : fn(); },
    // الخط والخريطة يتحمّلون بدري مع باقي الملفات
    init(o){
      if(!window.Scenes || play.on) return !!play.on;
      Scenes.init({base: '/scenes/', map: '/map.jpg', ...o}); document.fonts?.load('200px Rakkas', 'سالم').catch(() => {}); new Image().src = '/map.jpg';
      return play.on = true;
    },
    clear(){ gen++; prev = null; window.Scenes?.clear(); },   // رجع النت، أو طلع من الغرفة
  };
})();
