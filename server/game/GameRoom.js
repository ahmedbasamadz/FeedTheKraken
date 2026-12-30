// ============================================
// GameRoom - محرك اللعبة الكامل
// State Machine يدير كل مراحل وقواعد اللعبة
// ============================================

const crypto = require('crypto');
const C = require('./constants');
const { buildLongJourneyMap, VICTORY, START_HEX, SUPPLY_LINE_AFTER_ROW, isVictory, isValidExit, serializeMap } = require('./mapLong');
const { CHARACTERS, CHARACTER_BY_ID } = require('./characters');

const RESOLVE_DELAY_MS = 0;
const MUTINY_COMMIT_DELAY_MS = 0;

const BEFORE_SUPPLY_LINE = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13]);

const PHASES = {
  LOBBY: 'lobby',
  GATHERING: 'pirate_gathering',     // التجمع السري للقراصنة
  APPOINT: 'appoint_team',           // 1. تعيين فريق الملاحة
  LOYALTY_COMMIT: 'loyalty_commit',  // 2. سؤال الولاء - وضع المسدسات سراً
  POST_REVEAL: 'post_reveal',        // نافذة بطاقات "فوراً بعد كشف المسدسات"
  MUTINY_TIE: 'mutiny_tie',          // حل التعادل في مطيانة ناجحة
  NAV_CAPTAIN: 'nav_captain',        // 3. الملاحة - القبطان يختار
  NAV_LIEUTENANT: 'nav_lieutenant',  //    الـ Lieutenant يختار
  NAV_NAVIGATOR: 'nav_navigator',    //    الـ Navigator يختار
  MAP_ACTION: 'map_action',          // II. تنفيذ Map Action
  CARD_ACTION: 'card_action',        // III. تنفيذ Navigation Card Action
  CULT_RITUAL: 'cult_ritual',        // مراسم الـ Cult (بعد Cult Uprising)
  GAME_OVER: 'game_over',
};

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// [ف28] بطاقة أعادها الموجّه وأثرها قائم في نفس التمرّد: تبقى لصاحبها لتمرّد قادم
const REPEATED = 'أثر هذه البطاقة قائم في هذا التمرّد - احتفظ بها لتمرّد قادم';
// [ف24] وبطاقة تختار لاعبين: لا يتكرر نفس الأثر على نفس اللاعب
const SAME_TARGET = 'هذا الأثر قائم على لاعب اخترته - اختر غيره';

// [C01] خانات ينتهي عندها السفر ولو بقي سهم خارجها
const PIRATE_BAY = [VICTORY.PIRATE, 'وصلت السفينة إلى خليج القراصنة!'], SAILOR_BAY = [VICTORY.SAILOR, 'وصلت السفينة إلى مياه البحارة!'];
const LANDING_WINS = {
  22: PIRATE_BAY, 26: PIRATE_BAY, 29: PIRATE_BAY, 25: SAILOR_BAY, 28: SAILOR_BAY, 30: SAILOR_BAY,
  31: [VICTORY.CULT, 'وصلت السفينة إلى الكراكن!'],
};

// [قرار 19][ف19] مقارنة الأسماء داخل الغرفة فقط، والاسم المعروض كما كُتب. نفس النص بترميزين اسم واحد،
// ولا تفرق المسافات ولا الأحرف الخفية ولا حالة الأحرف. الحروف العربية المختلفة (أ ا، ة ه) تبقى مختلفة
const nameKey = (name) => String(name).replace(/[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\u2800]/gu, '')
  .normalize('NFC').toLowerCase().toUpperCase().toLowerCase().normalize('NFC');

class GameRoom {
  constructor(code, narratorId, mode = 'long') {
    // R-MIN5: اللعبة مصممة لـ 5 لاعبين كحد أدنى — رفض أي وضع أقل (test3/quick سابقاً)
    if (mode === 'three_player' || mode === 'test3') {
      throw new Error('عذراً يا قبطان! اللعبة مصممة لـ 5 لاعبين كحد أدنى.');
    }
    this.code = code;
    this.narratorId = narratorId;
    // [توحيد الخرائط] Long Journey فقط — خريطة الـ 31 خلية + 23 ورقة لكل الألعاب
    this.mode = 'long';
    this.phase = PHASES.LOBBY;
    this.readyPlayers = new Set();
    this.players = []; // بترتيب الجلوس (seat order = ترتيب الانضمام، الراوي يقدر يعدله)
    this.log = [];
    this.winner = null;
    this.winReason = null;

    // الخريطة والسفينة
    this.map = buildLongJourneyMap();
    this.shipHex = START_HEX;
    this.usedMapActions = new Set(); // الـ tokens تُستخدم مرة واحدة فقط

    // الأوراق
    this.drawPile = [];
    this.discardPile = []; // الـ Deep Sea
    this.cultRitualDeck = [];

    // عدّاد الجولات — حقلٌ للعرض فقط (لوحة الحالة وسجلّ أسرار اللاعب).
    // لا يدخل في أي قرار أو قاعدة؛ يزيد وحدَه في _finishRound().
    this.round = 1;

    // الأدوار الحالية
    this.captainId = null;
    this.lieutenantId = null;
    this.navigatorId = null;
    this.isEmergencyNav = false;

    // حالة المطيانة
    this.mutiny = null;
    // حالة الملاحة
    this.nav = null;
    this.lastPlayedCard = null;
    this.lastActivatedCharacter = null;
    // حالة معلقة (map action / card action / ritual)
    this.pending = null;
    // [إصلاح #7] معاينة المراقب (Look-Out) المعلقة: { playerId, card }
    this.lookoutPending = null;
    // [C16] نافذة عابرة بعد التعيين وقبل أول commitGuns — لبطاقات after_appoint
    this.afterAppointWindow = false;
    this.pausedForCharacters = null; // { timing, decisions: { [playerId]: 'pending' | 'skipped' | 'activated' } }
    // تعديلات بطاقات الشخصيات على المطيانة القادمة
    this.nextMutinyMods = this._freshMutinyMods();

    this.startingPlayerCount = 0;
    this.supplyLineCrossed = false;
    // [قرار 13][ف12] من سمّاهم المهرّب ولم يسحبوا بعد: يبقى التأثير إلى أول سحب لهم في هذه اللعبة ولو في جولة لاحقة
    this.smugglerIds = new Set();
    // [إصلاح #14] الاحتياطي العام: 40 مسدساً فيزيائياً (قواعد ص2)
    this.generalSupply = C.TOTAL_GUNS;
  }

  _freshMutinyMods() {
    return {
      excluded: new Set(),      // Minstrel: لا يشاركون
      mustReveal: new Set(),    // Agitator: يكشفون مسدساً على الأقل
      equalizer: false,         // عتبة = 1 وحد أقصى 1 لكل لاعب
      consultantId: null,       // صاحب الاختيار، ليُسأل من جديد إن لم يعد اختياره صالحاً
      consultantLtPick: null,   // المستشار يعين الـ Lieutenant (يُبث في publicState — C02)
    };
  }

  // ============ إدارة اللاعبين ============

  addPlayer(name, socketId) {
    if (this.phase !== PHASES.LOBBY) throw new Error('اللعبة بدأت بالفعل');
    if (this.players.length >= 11) throw new Error('الغرفة ممتلئة (11 لاعب كحد أقصى)');
    if (!nameKey(name)) throw new Error('أدخل اسماً');
    if (this.players.some(p => nameKey(p.name) === nameKey(name))) throw Object.assign(new Error('هذا الاسم مستخدم في الغرفة - اختر اسماً آخر'), { reason: 'name' });
    const player = {
      id: crypto.randomUUID(),
      socketId,
      name,
      seat: this.players.length,
      faction: null,
      originalFaction: null,
      alive: true,
      eliminated: null, // 'kraken' | 'overboard'
      guns: 0,
      offDuty: false,
      examined: false,    // خضع لـ Cabin Search أو Flogging → غير قابل للتحويل
      tongueCut: false,
      floggingResult: null, // الفريق الذي ثبت أنه "ليس منه"
      resumes: [],          // أوراق الملاحة المكشوفة أمامه (كقبطان)
      character: null,      // { id, revealed, usedFlags }
      connected: true,
      graceOver: false,     // انتهت مهلة الانقطاع: يضبطها الخادم بعد التحقق، ويلغيها رجوع اللاعب
    };
    this.players.push(player);
    this._log(`انضم ${name}`);
    return player;
  }

  // [ف34] انتهى حجز مقعد منقطع قبل بداية اللعبة. بعد البداية لا يُحذف أحد
  removeFromLobby(playerId) {
    const p = this.player(playerId);
    if (this.phase !== PHASES.LOBBY || !p || p.connected) return false;
    this.players = this.players.filter(q => q !== p);
    this.players.forEach((q, i) => { q.seat = i; });
    this.readyPlayers.delete(playerId);
    this._log(`انتهى حجز مقعد ${p.name}`, false, '');
    return true;
  }

  get alivePlayers() { return this.players.filter(p => p.alive); }
  player(id) { return this.players.find(p => p.id === id); }

  // screen: نص شاشة العرض إن كان السطر يذكر منقطعاً. فارغ = لا يصلها [ف37]
  _log(msg, secret = false, screen = undefined) {
    this.log.push(screen === undefined ? { t: Date.now(), msg, secret } : { t: Date.now(), msg, secret, screen });
  }

  _getUncommittedGuns(player) {
    if (!player) return 0;
    const committed = this.mutiny ? (this.mutiny.commitments.get(player.id) || 0) : 0;
    return Math.max(0, player.guns - committed);
  }

  // ============ بدء اللعبة ============

  start() {
    if (this.phase !== PHASES.LOBBY) throw new Error('اللعبة بدأت بالفعل'); // [N4]
    const n = this.players.length;
    // R-MIN5: 5 لاعبين كحد أدنى، 11 كحد أقصى (قواعد ص4/ص6 — خريطة Long موحّدة)
    if (n < 5 || n > 11) throw new Error('اللعبة تتطلب 5-11 لاعباً (الحد الأدنى 5)');
    // [E15][ف34] مقعد محجوز لمنقطع ليس لاعباً حاضراً، ولا يُلغى حجزه لنبدأ
    if (this.players.some(p => !p.connected)) throw new Error('يوجد لاعب منقطع - نبدأ إذا رجع أو انتهى حجز مقعده (30 ثانية)');
    this.readyPlayers.clear();
    this.startingPlayerCount = n;

    this._distributeFactions(n);
    this._dealCharacters();
    this._buildDecks();

    for (const p of this.players) p.guns = C.STARTING_GUNS;
    this.generalSupply -= n * C.STARTING_GUNS; // [إصلاح #14]

    this.phase = PHASES.GATHERING;
    this._log('بدأت اللعبة - التجمع السري للقراصنة');
  }

  _distributeFactions(n) {
    let bag = [];
    const comp = C.TEAM_COMPOSITIONS[n];
    if (comp.special5) {
      // قاعدة الـ 5 لاعبين: 3 بحارة + 2 قراصنة → إزالة واحد عشوائياً → إضافة قائد أتباع الطائفة
      let pool = [C.FACTIONS.SAILOR, C.FACTIONS.SAILOR, C.FACTIONS.SAILOR, C.FACTIONS.PIRATE, C.FACTIONS.PIRATE];
      pool = shuffle(pool);
      pool.pop(); // إزالة كيس عشوائي دون كشفه
      pool.push(C.FACTIONS.CULT_LEADER);
      bag = shuffle(pool);
    } else {
      for (let i = 0; i < comp.sailor; i++) bag.push(C.FACTIONS.SAILOR);
      for (let i = 0; i < comp.pirate; i++) bag.push(C.FACTIONS.PIRATE);
      for (let i = 0; i < comp.cult_leader; i++) bag.push(C.FACTIONS.CULT_LEADER);
      for (let i = 0; i < comp.cultist; i++) bag.push(C.FACTIONS.CULTIST);
      bag = shuffle(bag);
    }
    this.players.forEach((p, i) => {
      p.faction = bag[i];
      p.originalFaction = bag[i];
    });
  }

  _dealCharacters() {
    // ننحي بطاقة القبطان، نخلط البقية، نأخذ (عدد اللاعبين - 1)، نضيف القبطان ونخلط
    const others = shuffle(CHARACTERS.filter(c => c.id !== 'captain').map(c => c.id));
    const dealt = others.slice(0, this.players.length - 1);
    dealt.push('captain');
    const final = shuffle(dealt);
    const remaining = others.slice(this.players.length - 1);

    this.players.forEach((p, i) => {
      p.character = { id: final[i], revealed: false, gunsmithActive: false };
    });

    // من معه بطاقة القبطان يكشفها فوراً ويصبح القبطان الأول + يأخذ بطاقة بديلة
    const firstCaptain = this.players.find(p => p.character.id === 'captain');
    this.captainId = firstCaptain.id;
    const replacement = remaining[0];
    firstCaptain.character = { id: replacement, revealed: false, gunsmithActive: false };
    this._log(`${firstCaptain.name} هو القبطان الأول`);
  }

  _buildDecks() {
    // [توحيد الخرائط] مجموعة Long Journey الـ 23 ورقة لكل الألعاب (قواعد ص6)
    this.drawPile = shuffle(C.buildLongJourneyDeck());
    this.cultRitualDeck = shuffle(C.buildCultRitualDeck());
  }

  // التجمع السري: رقمياً، القراصنة يشوفون بعض في التطبيق مباشرة
  getPirateGatheringInfo(playerId) {
    const p = this.player(playerId);
    if (!p || p.faction !== C.FACTIONS.PIRATE) return null;
    return this.players
      .filter(q => q.faction === C.FACTIONS.PIRATE)
      .map(q => ({ id: q.id, name: q.name }));
  }

  finishGathering() {
    this._assertPhase(PHASES.GATHERING); // [N4]
    // [إصلاح #17] تثبيت قائمة "القراصنة المعروفين" لحظة التجمع السري -
    // ذاكرة اللاعبين لا تتأثر بتعديلات لاحقة (تحويل/تدخل راوٍ)
    const cohort = this.players
      .filter(q => q.originalFaction === C.FACTIONS.PIRATE)
      .map(q => ({ id: q.id, name: q.name }));
    for (const p of this.players) {
      if (p.originalFaction === C.FACTIONS.PIRATE) p.pirateCohort = cohort;
    }
    this.readyPlayers.clear();
    this.phase = PHASES.APPOINT;
    this._log('انتهى التجمع - تبدأ الرحلة!');
    this._checkPauseForCharacters('before_appoint');
  }

  // بلا راوٍ: تبدأ وحدها حين يكون الجميع حاضرين وجاهزين. تُفحص بعد كل ما قد يكمل الشرط: جاهزية، أو رجوع منقطع، أو انتهاء حجزه
  tryStart() {
    if (this.phase !== PHASES.LOBBY || this.narratorId || this.players.length < 5) return;
    if (this.players.every(p => p.connected && this.readyPlayers.has(p.id))) this.start();
  }

  toggleReady(playerId) {
    const p = this.player(playerId);
    if (!p) throw new Error('لاعب غير صالح');
    
    if (this.phase !== PHASES.LOBBY && this.phase !== PHASES.GATHERING) {
      throw new Error('تأكيد الجاهزية غير متاح في هذه المرحلة');
    }

    if (this.phase === PHASES.LOBBY) {
      if (this.readyPlayers.has(playerId)) {
        this.readyPlayers.delete(playerId);
        this._log(`${p.name} غير جاهز`);
      } else {
        this.readyPlayers.add(playerId);
        this._log(`${p.name} جاهز لبدء اللعبة`);
        
        this.tryStart();
      }
    } else if (this.phase === PHASES.GATHERING) {
      if (this.readyPlayers.has(playerId)) {
        this.readyPlayers.delete(playerId);
        this._log(`${p.name} غير جاهز لبدء الرحلة`);
      } else {
        this.readyPlayers.add(playerId);
        this._log(`${p.name} جاهز لبدء الرحلة`);
        
        // Auto finish gathering if all players are ready and there is no narrator
        if (!this.narratorId && this.readyPlayers.size === this.players.length) {
          this.readyPlayers.clear();
          this.finishGathering();
        }
      }
    }
  }

  // ============ المرحلة 1: تعيين فريق الملاحة ============

  appointTeam(captainId, ltId, navId) {
    this._assertPhase(PHASES.APPOINT);
    if (this.pausedForCharacters) throw new Error('بانتظار قرار بطاقة');
    if (captainId !== this.captainId) throw new Error('فقط القبطان يعيّن الفريق');
    if (this.pending) throw new Error('يجب إنهاء القرار المعلّق أولاً'); // [N1] مثل ملّاح الطوارئ
    const crew = this.alivePlayers.filter(p => p.id !== this.captainId);
    if (crew.length < 2) return this._appointSmallCrew(crew[0] || null, ltId, navId);
    const lt = this.player(ltId), nav = this.player(navId);
    if (!lt || !nav || !lt.alive || !nav.alive) throw new Error('لاعب غير صالح');
    if (ltId === navId) throw new Error('لا يمكن أن يكون نفس الشخص المساعد والملّاح');
    if (ltId === this.captainId || navId === this.captainId) throw new Error('القبطان لا يعيّن نفسه');
    // استثناء: علامات Off-duty تُتجاهل إذا لم يتبق لاعبون كافون
    const pool = this.appointableCrew();
    if (!pool.includes(lt) || !pool.includes(nav)) throw new Error('لا يمكن تعيين لاعب في استراحة');
    // المستشار (Consultant): إذا فُعّلت، الـ Lieutenant محدد مسبقاً
    // [إصلاح #10] إعادة التحقق من صلاحية الاختيار وقت التعيين (قد تتغير الحالة بعد التفعيل)
    if (this.nextMutinyMods.consultantLtPick) {
      const pin = this.player(this.nextMutinyMods.consultantLtPick);
      if (!pool.includes(pin)) {
        this.nextMutinyMods.consultantLtPick = null;
        this._log('اختيار المستشار لم يعد صالحاً - يُتجاهل');
      }
    }
    if (this.nextMutinyMods.consultantLtPick && ltId !== this.nextMutinyMods.consultantLtPick) {
      throw new Error('المستشار عيّن المساعد بالفعل');
    }

    this._openLoyaltyQuestion(ltId, navId);
    this._log(`القبطان عيّن ${lt.name} (Lieutenant) و ${nav.name} (Navigator)`);
    if (!this._checkPauseForCharacters('after_appoint')) this._openVote();
  }

  // من يجوز تعيينه الآن: علامات Off-duty تُتجاهل كلها إذا لم يبق لاعبان متاحان (قواعد: Off-Duty)
  appointableCrew() {
    const crew = this.alivePlayers.filter(p => p.id !== this.captainId);
    const free = crew.filter(p => !p.offDuty);
    return free.length >= 2 ? free : crew;
  }

  // [ف4] القبطان مع لاعب واحد أو وحده: المركز الذي لا يملؤه أحد يبقى فارغاً ويُحسم عشوائياً أثناء الملاحة
  _appointSmallCrew(only, ltId, navId) {
    if (!only) {
      this._assertNoLookoutPending(); // الملاحة الفورية تسحب أوراقاً
      this.lieutenantId = null;
      this.navigatorId = null;
      this.isEmergencyNav = false;
      this._log('القبطان وحده على السفينة - المراكز الفارغة تُحسم عشوائياً');
      this.triggerStartNavigation();
      return;
    }
    const asLt = ltId === only.id, asNav = navId === only.id;
    if (asLt === asNav || (ltId && !asLt) || (navId && !asNav)) throw new Error('اختر مركزاً واحداً للاعب المتبقي');
    if (this.nextMutinyMods.consultantLtPick === only.id && !asLt) throw new Error('المستشار عيّن المساعد بالفعل');
    this._openLoyaltyQuestion(asLt ? only.id : null, asNav ? only.id : null);
    this._log(`القبطان عيّن ${only.name} (${asLt ? 'Lieutenant' : 'Navigator'}) - المركز الآخر يُحسم عشوائياً`);
    if (!this._checkPauseForCharacters('after_appoint')) this._openVote();
  }

  _openLoyaltyQuestion(ltId, navId) {
    this.lieutenantId = ltId;
    this.navigatorId = navId;
    this.isEmergencyNav = false;
    // [C16] افتح نافذة after_appoint العابرة حتى أول commitGuns
    this.afterAppointWindow = true;

    // المرحلة 2: سؤال الولاء
    this.phase = PHASES.LOYALTY_COMMIT;
    this.voteNo = (this.voteNo || 0) + 1;
    this.mutiny = {
      no: this.voteNo,        // رقم هذا التصويت: صوت من تصويت أقدم لا يُحسب هنا
      commitments: new Map(), // playerId -> ما في قبضته: صوته وما أضافه المحرّك الخفي. يبقى ضمن guns حتى الحسم
      forced: new Map(),      // playerId -> ما أضافه المحرّك الخفي منها
      revealed: false,
      startedAt: Date.now(),
      doubled: new Set(),     // Troublemaker: مسدساتهم تُحسب مضاعفة
      pacified: new Set(),    // Peacemaker: مسدساتهم ترجع ولا تُحسب
      halved: false,          // Rabble-rouser
      strategists: new Set(), // Master Strategist المفعّلون
      tieQueue: null,
      tieChooser: null,       // من له حق إسقاط المتعادل التالي
    };
  }

  // [قرار 15][ف13] التصويت يبدأ بعد أسئلة ما بعد التعيين. من هنا إلى الحسم أو الإلغاء يرى الجميع الأرصدة كما هي الآن،
  // والصورة جزء من هذا التصويت وتنتهي معه. إن استُخدمت بطاقة «بعد التعيين» قبل أول صوت تُؤخذ الصورة من جديد.
  _openVote() {
    if (this.phase !== PHASES.LOYALTY_COMMIT || this.pausedForCharacters || this.mutiny.commitments.size) return;
    this.mutiny.shown = { guns: new Map(this.players.map(p => [p.id, p.guns])), supply: this.generalSupply };
  }

  get voteOpen() { return !!this.mutiny?.shown; }

  // ============ المرحلة 2: سؤال الولاء / المطيانة ============

  // العتبة والحد الفعليان الآن. هذا مصدرهما الوحيد، والصفحات تعرضهما كما هما [A1]
  mutinyThreshold() {
    const base = C.mutinyThreshold(this.startingPlayerCount || this.players.length);
    if (this.nextMutinyMods.equalizer) return 1;
    return this.mutiny?.halved ? Math.ceil(base / 2) : base; // Rabble-rouser
  }

  // [قرار 5] مع المُعادِل: مسدس واحد لكل لاعب من كل الطرق مجتمعة
  _voteCap() { return this.nextMutinyMods.equalizer ? 1 : Infinity; }

  // كم يمكن أن يُضاف إلى قبضة هذا اللاعب فوق ما فيها
  _canAddToFist(p) {
    return Math.min(this._getUncommittedGuns(p), this._voteCap() - (this.mutiny?.commitments.get(p.id) || 0));
  }

  // ما يجوز لهذا اللاعب أن يصوّت به، ولماذا
  _voteLimits(p) {
    const m = this.nextMutinyMods;
    if (m.excluded.has(p.id)) return { min: 0, max: 0, reason: 'excluded' };
    const max = Math.min(p.guns, this._voteCap());
    if (m.mustReveal.has(p.id) && max > 0) return { min: 1, max, reason: 'forced' };
    return { min: 0, max, reason: m.equalizer ? 'equalizer' : null };
  }

  // [قرار 6] صوت واحد لكل لاعب، ولا يتغيّر بعد قبوله
  commitGuns(playerId, count, voteNo) {
    this._assertPhase(PHASES.LOYALTY_COMMIT);
    if (this.pausedForCharacters) throw new Error('بانتظار قرار بطاقة');
    const elapsed = Date.now() - (this.mutiny?.startedAt || 0);
    if (elapsed < MUTINY_COMMIT_DELAY_MS) {
      throw new Error('الرجاء الانتظار 7 ثوانٍ لإتاحة الفرصة لاستخدام قدرات الشخصيات.');
    }
    const p = this.player(playerId);
    if (!p || !p.alive) throw new Error('لاعب غير صالح');
    if (playerId === this.captainId) throw new Error('القبطان لا يشارك في التمرّد');
    if (voteNo !== undefined && voteNo !== this.mutiny.no) throw new Error('هذا التصويت انتهى، راجع شاشتك');
    if (this.mutiny.commitments.has(playerId)) throw new Error('صوتك مثبّت ولا يتغيّر');
    const { min, max, reason } = this._voteLimits(p);
    if (!Number.isInteger(count) || count < 0) throw new Error('عدد مسدسات غير صالح'); // [A7]
    if (reason === 'excluded' && count > 0) throw new Error('المنشد استبعدك من هذا التمرّد');
    if (count < min) throw new Error('المحرّض يلزمك بكشف مسدس واحد على الأقل');
    if (count > this._voteCap()) throw new Error('المُعادِل: مسدس واحد كحد أقصى');
    if (count > max) throw new Error('عدد مسدسات غير صالح');
    this.mutiny.commitments.set(playerId, count);
    // [C16] أول قرار يُغلق نافذة after_appont
    this.afterAppointWindow = false;
  }

  get allCommitted() {
    const eligible = this.alivePlayers.filter(p => p.id !== this.captainId);
    return eligible.every(p => this.mutiny.commitments.has(p.id));
  }

  revealMutiny() {
    this._assertPhase(PHASES.LOYALTY_COMMIT);
    // بطاقة أعادها الموجّه تُسأل الآن: الكشف فوقها يُضيّع أسئلة ما بعد الكشف
    if (this.pausedForCharacters) throw new Error('بانتظار قرار بطاقة');
    if (!this.allCommitted) throw new Error('لم يقرر الجميع بعد');
    return this._reveal();
  }

  _reveal() {
    this.afterAppointWindow = false; // انتهى وقت بطاقات «بعد التعيين»، ولو فتح الراوي الكشف قبل أول صوت
    this.mutiny.revealed = true;
    this.mutiny.revealedAt = Date.now();
    // نافذة "فوراً بعد كشف المسدسات": بطاقات after_reveal تُفعَّل الآن،
    // ثم القبطان (أو الراوي) يستدعي resolveMutinyOutcome لحساب النتيجة.
    this.phase = PHASES.POST_REVEAL;
    this._log('كُشفت المسدسات - نافذة بطاقات الشخصيات مفتوحة');
    this._checkPauseForCharacters('after_reveal');
    return { revealed: true };
  }

  resolveMutinyOutcome() {
    this._assertPhase(PHASES.POST_REVEAL);
    if (this.pausedForCharacters) throw new Error('بانتظار قرار بطاقة');
    this._assertNoLookoutPending(); // [إصلاح #7] قد يبدأ هذا المسار ملاحة (سحب أوراق)

    const elapsed = Date.now() - (this.mutiny?.revealedAt || 0);
    if (elapsed < RESOLVE_DELAY_MS) {
      throw new Error(`حسم التمرد غير متاح قبل مرور 15 ثانية (تبقت ${Math.ceil((RESOLVE_DELAY_MS - elapsed) / 1000)} ثانية)`);
    }

    let total = 0;
    for (const pid of this.mutiny.commitments.keys()) total += this._voteScore(pid);
    const threshold = this.mutinyThreshold();
    Object.assign(this.mutiny, { total, threshold }); // للنتيجة المعلنة، ولو تأخر الحسم بسبب تعادل

    this._log(`تمرّد: ${total} مسدس مكشوف (المطلوب ${threshold})`);

    if (total >= threshold) {
      return this._resolveSuccessfulMutiny();
    } else {
      // فشلت: الكل يسترجع مسدساته، ننتقل للملاحة
      this._log('فشل التمرّد - تستمر الملاحة');
      this._publishMutiny(false, this.captainId, () => 0);
      this.mutiny = null;
      // بطاقات «التمرّد القادم» انتهت معه
      Object.assign(this.nextMutinyMods, { excluded: new Set(), mustReveal: new Set(), equalizer: false });
      this.triggerStartNavigation();
      return { success: false };
    }
  }

  // [N201] بطاقة أعادها الموجّه تضيف هدفاً ثانياً ولا تلغي الأول. نفس اللاعب مرتين لا يزيد شيئاً: يُرفض ولا تُستهلك البطاقة
  _addMutinyTarget(set, targetId) {
    if (!this.player(targetId)?.alive) throw new Error('هدف غير صالح');
    if (set.has(targetId)) throw new Error('هذا اللاعب عليه نفس التأثير أصلاً - اختر غيره');
    set.add(targetId);
  }

  // ما يُحسب للاعب في المجموع: قبضته، مضاعفة أو ملغاة
  _voteScore(pid) {
    if (this.mutiny.pacified.has(pid)) return 0;                                 // Peacemaker
    return this.mutiny.commitments.get(pid) * (this.mutiny.doubled.has(pid) ? 2 : 1); // Troublemaker
  }

  // النتيجة كما حسمها الخادم، يعرضها الجميع كما هي [A2]: صوت اللاعب، وما أُضيف له، وما حُسب، وما صُرف منه فعلاً وما رجع
  _publishMutiny(success, captainId, spentOf) {
    const { no, total, threshold, commitments, forced } = this.mutiny;
    this.lastMutiny = {
      no, success, total, threshold, captainId, previousCaptainId: this.captainId,
      rows: [...commitments].map(([id, n]) => {
        const added = forced.get(id) || 0, spent = spentOf(id);
        return { id, vote: n - added, forced: added, score: this._voteScore(id), spent, back: n - spent };
      }),
    };
  }

  _resolveSuccessfulMutiny() {
    // الفائز = من كشف أكثر مسدسات (الـ Peacemaker target لا يُحتسب)
    // [إصلاح #3] مقطوع اللسان لا يصبح قبطاناً: عدّه = 0 عند تحديد القبطان (قواعد ص13)
    // [إصلاح #5] مضاعفة Troublemaker تنطبق على تحديد الفائز أيضاً ("للمطيانة الحالية" كلها)
    const counts = [];
    for (const pid of this.mutiny.commitments.keys()) {
      const n = this._voteScore(pid);
      if (n > 0 && !this.player(pid)?.tongueCut) counts.push({ pid, n });
    }
    // حالة حدية: كل الكاشفين مقطوعو اللسان → لا فائز مؤهل، القبطان الحالي يبقى
    if (counts.length === 0) {
      this._log('لا فائز مؤهل (الكاشفون مقطوعو اللسان) - القبطان يبقى في منصبه');
      this._finishMutiny(this.captainId);
      return { success: true, newCaptain: this.captainId };
    }
    const max = Math.max(...counts.map(c => c.n));
    const tied = counts.filter(c => c.n === max).map(c => c.pid);

    if (tied.length === 1) {
      this._finishMutiny(tied[0]);
      return { success: true, newCaptain: tied[0] };
    }
    // تعادل: القبطان الحالي يُسقط أول لاعب، ثم المُسقَط يختار التالي (قواعد ص10)
    this.phase = PHASES.MUTINY_TIE;
    this.mutiny.tieQueue = tied;
    this.mutiny.tieChooser = this.captainId; // [إصلاح #2] تتبع من له حق الإسقاط
    this._log(`تعادل بين ${tied.length} لاعبين - القبطان يحسم`);
    return { success: true, tie: tied };
  }

  // القبطان (ثم المُسقَط الأخير) يختار من يخفض يده
  resolveTieDrop(chooserId, dropId) {
    this._assertPhase(PHASES.MUTINY_TIE);
    // [إصلاح #2] فرض دورة الاختيار: القبطان أولاً، ثم كل مُسقَط يختار التالي
    if (chooserId !== this.mutiny.tieChooser)
      throw new Error('ليس دورك في الاختيار');
    const q = this.mutiny.tieQueue;
    if (!q.includes(dropId)) throw new Error('هذا اللاعب ليس في التعادل');
    this.mutiny.tieQueue = q.filter(id => id !== dropId);
    this.mutiny.tieChooser = dropId; // المُسقَط يختار التالي
    if (this.mutiny.tieQueue.length === 1) {
      this._finishMutiny(this.mutiny.tieQueue[0]);
      return { newCaptain: this.captainId };
    }
    return { remaining: this.mutiny.tieQueue };
  }

  _finishMutiny(newCaptainId) {
    // كل المشاركين في مطيانة ناجحة يُسقطون مسدساتهم المكشوفة
    const spent = new Map();
    for (const [pid, n] of this.mutiny.commitments) {
      const p = this.player(pid);
      let lost = n;
      if (this.mutiny.pacified.has(pid)) lost = 0;                 // تُعاد لمخزونه
      if (this.mutiny.strategists.has(pid) && pid !== newCaptainId) lost = 0; // الاستراتيجي يسترجعها
      const oldGuns = p.guns;
      p.guns -= lost;
      this.generalSupply += lost; // [إصلاح #14] المسدسات المرمية تعود للاحتياطي
      // صانع الأسلحة: يسترجع مسدساً واحداً بعد مطيانة ناجحة شارك فيها
      if (p.character?.gunsmithActive && n > 0 && lost > 0) {
        p.guns += 1;
        this.generalSupply -= 1; // [إصلاح #14] (مضمون ≥1 لأن lost ≥ 1)
        lost -= 1;
      }
      spent.set(pid, lost);
      console.log(`[GUNS] ${p.name}: ${oldGuns} -> ${p.guns} (Reason: mutiny)`);
      this._log(`[سلاح] ${p.name}: تم خصم ${lost} مسدسات (الرصيد: ${p.guns})`);
    }
    this._publishMutiny(true, newCaptainId, (id) => spent.get(id));
    const stays = newCaptainId === this.captainId; // [قرار 7] كل المتمردين مقطوعو اللسان
    const nc = this.player(newCaptainId);
    this.captainId = newCaptainId;
    this.lieutenantId = null;
    this.navigatorId = null;
    this._log(stays ? `نجح التمرّد، ويبقى ${nc.name} قبطانًا` : `نجح التمرّد! ${nc.name} هو القبطان الجديد`);
    // ملاحظة: علامات Off-duty لا تُمرر بعد مطيانة، والجولة تبدأ من جديد
    this.mutiny = null;
    this.nextMutinyMods = this._freshMutinyMods();
    this.phase = PHASES.APPOINT;
    this._checkPauseForCharacters('before_appoint');
  }

  // ============ المرحلة 3: الملاحة ============

  // [إصلاح #7] لا تعديل على كومة السحب وثمة معاينة Look-Out معلقة
  _assertNoLookoutPending() {
    if (this.lookoutPending) {
      throw new Error('بانتظار قرار بطاقة'); // [قرار 20] لا يُذكر من يعاين ولا أي بطاقة
    }
  }

  _startNavigation() {
    // إعادة الخلط إذا قلّت الأوراق عن 4 قبل الملاحة
    if (this.drawPile.length < C.RESHUFFLE_THRESHOLD) {
      this.drawPile = shuffle([...this.drawPile, ...this.discardPile]);
      this.discardPile = [];
      this._log('أُعيد خلط الأوراق (Deep Sea + Draw Pile)');
    }

    const draw = (n) => this.drawPile.splice(0, n);

    const capCount = this.smugglerIds.has(this.captainId) ? 3 : 2;
    // مركز Lieutenant فارغ: تُسحب ورقتاه أيضاً ويُحسم الاختيار بينهما عشوائياً (قواعد: Emergency Navigation)
    const ltCount = this.smugglerIds.has(this.lieutenantId) ? 3 : 2;

    // [إصلاح #13] سحب أوراق القبطان والـ Lieutenant معاً مقدماً (قواعد ص10:
    // "القبطان يسحب أعلى ورقتين... الـ Lieutenant يسحب الورقتين التاليتين") -
    // يمنع تسرب ورقة القبطان المرمية إلى يد الـ Lieutenant عبر إعادة خلط طارئة
    if (this.drawPile.length < capCount + ltCount) this._emergencyReshuffle();
    this.nav = {
      captainCards: draw(capCount),
      ltCards: draw(ltCount),
      ltCount,
      logbook: [],
      played: null,
      archivistUsedBy: new Set(),
    };
    for (const id of [this.captainId, this.lieutenantId]) this.smugglerIds.delete(id); // [قرار 13] سحبوا: انتهى التأثير
    this.phase = PHASES.NAV_CAPTAIN;
    this._checkPauseForCharacters('before_draw'); // Check for Archivist in NAV_CAPTAIN
  }

  // الأرشيفي: القبطان/Lieutenant المختار يرمي أوراقه ويسحب ورقتين جديدتين
  // [غموض موثق 5.6.6] نص البطاقة "قبل سحب أوراق الملاحة" لكن التأثير يفترض أوراقاً
  // مسحوبة؛ التفسير الوحيد ذو المعنى = أثناء مرحلتي NAV_CAPTAIN/NAV_LIEUTENANT (كما هنا)
  archivistRedraw(targetId) {
    this._assertNoLookoutPending();
    const hand = this._handOf(targetId);
    if (!hand.length) throw new Error('الأوراق لم تعد في يدك');
    if (this.drawPile.length < 2) this._emergencyReshuffle(); // [C03] Trigger reshuffle if < 2
    this.discardPile.push(...hand.splice(0));
    hand.push(...this.drawPile.splice(0, 2));
  }

  // أوراق القبطان أو المساعد ما دامت في يده، أي قبل أن يختار منها
  _handOf(playerId) {
    if (playerId === this.captainId) return this.nav?.captainCards || [];
    if (playerId === this.lieutenantId) return this.nav?.ltCards || [];
    return [];
  }

  _emergencyReshuffle() {
    // حالة نادرة: نفدت الأوراق أثناء الملاحة (Archivist/Smuggler/Look-Out)
    // [E1] ما بقي في المجموعة يبقى فوق المخلوطة: لا تضيع ورقة من الـ23
    this.drawPile.push(...shuffle(this.discardPile));
    this.discardPile = [];
    this._log('إعادة خلط طارئة أثناء الملاحة');
  }

  captainChoose(playerId, keepIndices) {
    this._assertPhase(PHASES.NAV_CAPTAIN);
    if (this.pausedForCharacters) throw new Error('بانتظار قرار بطاقة');
    if (playerId !== this.captainId) throw new Error('ليس دورك');
    this._chooseKeepOne(this.nav.captainCards, keepIndices);
    this._endOfferTo(playerId);
    // [إصلاح #13] أوراق الـ Lieutenant مسحوبة مقدماً في _startNavigation
    if (!this.lieutenantId) {
      this._chooseKeepOne(this.nav.ltCards, crypto.randomInt(this.nav.ltCards.length));
      return this._openLogbook();
    }
    this.phase = PHASES.NAV_LIEUTENANT;
    this._checkPauseForCharacters('before_draw'); // Check for Archivist in NAV_LIEUTENANT
  }

  lieutenantChoose(playerId, keepIndices) {
    this._assertPhase(PHASES.NAV_LIEUTENANT);
    if (this.pausedForCharacters) throw new Error('بانتظار قرار بطاقة');
    if (playerId !== this.lieutenantId) throw new Error('ليس دورك');
    this._chooseKeepOne(this.nav.ltCards, keepIndices);
    this._endOfferTo(playerId);
    return this._openLogbook();
  }

  _openLogbook() {
    // الـ Logbook يُخلط (رقمياً: ترتيب عشوائي)
    this.nav.logbook = shuffle(this.nav.logbook);
    this.phase = PHASES.NAV_NAVIGATOR;
    if (!this.navigatorId) return this._playFromLogbook(crypto.randomInt(this.nav.logbook.length));
  }

  // اختار ورقته بدل أن يجيب عن عرض الأرشيفي: انتهى العرض [N11]
  _endOfferTo(playerId) {
    if (this.archivistOffer?.targetId === playerId) this.archivistOffer = null;
  }

  _chooseKeepOne(cards, keepIndex) {
    if (!Number.isInteger(keepIndex) || keepIndex < 0 || keepIndex >= cards.length) throw new Error('اختيار غير صالح'); // [N2]
    const kept = cards[keepIndex];
    cards.forEach((c, i) => { if (i !== keepIndex) this.discardPile.push(c); });
    cards.length = 0; // اليد فرغت: لا تُعاد الأوراق مرتين لاحقاً
    this.nav.logbook.push(kept);
  }

  navigatorChoose(playerId, keepIndex) {
    this._assertPhase(PHASES.NAV_NAVIGATOR);
    if (playerId !== this.navigatorId) throw new Error('ليس دورك');
    if (!Number.isInteger(keepIndex) || keepIndex < 0 || keepIndex >= this.nav.logbook.length) throw new Error('اختيار غير صالح');
    return this._playFromLogbook(keepIndex);
  }

  _playFromLogbook(keepIndex) {
    const played = this.nav.logbook[keepIndex];
    const discarded = this.nav.logbook[1 - keepIndex];
    this.discardPile.push(discarded);
    this.nav.logbook = [];
    this.nav.played = played;
    // من أبحر فعلاً، ولو انتقلت القبطانية بعدها في نفس الجولة: لعلامات الاستراحة
    this.nav.sailed = { captain: this.captainId, lieutenant: this.lieutenantId, navigator: this.navigatorId };
    return this._executeNavigationCard(played);
  }

  // رفض الأوامر: الـ Navigator يقفز من السفينة
  denyCommand(playerId) {
    this._assertPhase(PHASES.NAV_NAVIGATOR);
    if (playerId !== this.navigatorId) throw new Error('فقط الملّاح يرفض الأوامر');
    const nav = this.player(playerId);
    // [E9] من بقي ليصبح ملاح طوارئ؟ إن لم يبق أحد تبدأ الملاحة فوراً ومركز الملاح يُحسم عشوائياً
    const candidates = this.alivePlayers.filter(p => ![playerId, this.captainId, this.lieutenantId].includes(p.id));
    if (!candidates.length && this.lookoutPending?.playerId !== playerId) this._assertNoLookoutPending();
    // كلتا الورقتين للـ Deep Sea
    this.discardPile.push(...this.nav.logbook);
    this.nav.logbook = [];
    nav.alive = false;
    nav.eliminated = 'overboard';
    this._log(`${nav.name} رفض الأوامر وقفز من السفينة!`);
    // ملاحظة قانونية: قائد أتباع الطائفة لا يفوز بالقفز حتى على مساحة Feed the Kraken
    this.navigatorId = null;
    this._onEliminated(nav);
    if (!candidates.length) {
      this.isEmergencyNav = true;
      this.phase = PHASES.APPOINT;
      this._log('لا أحد متاح كملاح طوارئ - المركز يُحسم عشوائياً');
      this.triggerStartNavigation();
      return { emergencyNeeded: false };
    }
    this.phase = PHASES.APPOINT; // مؤقتاً: القبطان يختار Emergency Navigator
    this.pending = { type: 'emergency_navigator' };
    return { emergencyNeeded: true };
  }

  // [E8] لاعب خرج من السفينة: لا يجوز أن تبقى اللعبة بانتظار قرار منه
  _onEliminated(p) {
    this.smugglerIds.delete(p.id); // [ف26] انتهى ما كان ينتظره، ولا ينتقل لأحد
    if (this.lookoutPending?.playerId === p.id) this.lookoutPending = null;
    if (this.archivistOffer?.targetId === p.id) this.archivistOffer = null;
    if (this.pausedForCharacters?.decisions[p.id] === 'pending') {
      this.pausedForCharacters.decisions[p.id] = 'skipped';
      this._checkPauseResolution();
    }
  }

  setEmergencyNavigator(captainId, navId) {
    if (this.pending?.type !== 'emergency_navigator') throw new Error('لا حاجة لملاح طوارئ');
    this._assertNoLookoutPending(); // [إصلاح #7] الملاحة الفورية تسحب أوراقاً
    if (captainId !== this.captainId) throw new Error('فقط القبطان');
    const nav = this.player(navId);
    if (!nav || !nav.alive || navId === this.captainId || navId === this.lieutenantId)
      throw new Error('اختيار غير صالح');
    // يجوز اختيار لاعب Off-duty، ولا مطيانة ضده
    this.navigatorId = navId;
    this.isEmergencyNav = true;
    this.pending = null;
    this._log(`${nav.name} ملاح طوارئ - تُعاد الملاحة فوراً`);
    this.triggerStartNavigation();
  }

  // ============ تنفيذ ورقة الملاحة ============

  // [قاعدة الحركة] طبقة تأكيد واحدة: السهم على الخلية الحالية هو ما يحدد الهدف،
  // والورقة (لونها) تختار أحد الأسهم الثلاثة فقط. كل سهم = خطوة واحدة شمالاً.
  _resolveShipDest(color) {
    const fromHex = this.map[this.shipHex];
    if (!fromHex) throw new Error('السفينة على خلية غير معروفة: ' + this.shipHex);
    const dest = fromHex.exits[color];
    if (!dest) {
      throw new Error(`لا يوجد سهم ${color} من ${this.shipHex} — حركة مستحيلة`);
    }
    // حتى لو كان dest ثابت نصر، يجب أن يكون داخل exits (مصدر الحقيقة الوحيد).
    // وإلا فالتحقق من الخطوة الواحدة شمالاً صراحةً:
    if (!isVictory(dest) && !isValidExit(fromHex, dest, this.map)) {
      throw new Error(`سهم ${color} من ${this.shipHex} → ${dest} يخالف قاعدة الخطوة الواحدة`);
    }
    return { fromHex, dest };
  }

  // أداة الراوي move_ship: إلى إحدى مخارج الخلية الحالية فقط — يبقي قاعدة "اتبع السهم".
  _applyLegalShipMove(targetHexId) {
    const fromHex = this.map[this.shipHex];
    if (typeof targetHexId !== 'string' || !fromHex || !Object.values(fromHex.exits).includes(targetHexId)) {
      throw new Error('السفينة لا تنتقل إلا إلى خانة مجاورة أمامها');
    }
    // الوصول إلى خانة فوز ينهي اللعبة، وهذا من أداة إنهاء اللعبة لا من نقل السفينة
    if (isVictory(targetHexId) || LANDING_WINS[this.map[targetHexId]?.num]) throw new Error('هذه خانة فوز، ولا تُنقل السفينة إليها يدويًا. لإنهاء اللعبة استخدم زر «إنهاء اللعبة بنتيجة»');
    if (!isValidExit(fromHex, targetHexId, this.map)) throw new Error('السفينة لا تنتقل إلا إلى خانة مجاورة أمامها');
    this.shipHex = targetHexId;
  }

  _hasOtherAlive() { return this.alivePlayers.some(p => p.id !== this.captainId); }

  _executeNavigationCard(card) {
    // الورقة المكشوفة تصبح résumé أمام القبطان - لا تعود للمجموعة أبداً
    const captain = this.player(this.captainId);
    captain.resumes.push(card);

    this.lastPlayedCard = {
      color: card.color,
      action: card.action,
      navigatorName: this.player(this.navigatorId)?.name || 'ملاح طوارئ / النظام',
      timestamp: Date.now(),
    };

    // I. تحريك السفينة — قراءة السهم من الخلية الحالية فقط (ليس من لون الورقة)
    const { fromHex, dest } = this._resolveShipDest(card.color);
    this._log(`كُشفت ورقة ${card.color} (${card.action}) — ${fromHex.id} → ${dest}`);

    if (isVictory(dest)) {
      return this._endGame(dest);
    }
    const toHex = this.map[dest];

    // [C01] Immediate Victory on Landing Spaces
    if (LANDING_WINS[toHex.num]) {
      this.shipHex = dest; // [E17] تُرسم حيث انتهت الرحلة
      return this._endGame(...LANDING_WINS[toHex.num]);
    }
    // عبور خط الإمداد → كل لاعب يستعيد مسدساته حتى 3
    // [توحيد الخرائط] خط الإمداد موجود دائماً (خريطة Long موحّدة - قواعد ص12)
    if (BEFORE_SUPPLY_LINE.has(fromHex.num) && !BEFORE_SUPPLY_LINE.has(toHex.num) && !this.supplyLineCrossed) {
      this.supplyLineCrossed = true;
      for (const p of this.alivePlayers) {
        if (p.guns < C.SUPPLY_REFILL_TO) {
          // [إصلاح #14] التجديد من الاحتياطي العام، وبقدر المتاح فيه
          const give = Math.min(C.SUPPLY_REFILL_TO - p.guns, this.generalSupply);
          p.guns += give;
          this.generalSupply -= give;
        }
      }
      this._log('عبرت السفينة خط الإمداد - تم تجديد المسدسات حتى 3');
    }
    this.shipHex = dest;

    // II. هل في المساحة الجديدة Map Action لم يُستخدم؟
    // [N107] كل أحداث الخريطة وMermaid وTelescope تتطلب لاعباً آخر؛ إن لم يوجد تُتخطى
    if (toHex.action && !this.usedMapActions.has(dest) && this._hasOtherAlive()) {
      this.pending = { type: 'map_action', action: toHex.action, hexId: dest, card };
      this.phase = PHASES.MAP_ACTION;
      return { mapAction: toHex.action };
    }
    // III. مباشرة لتنفيذ Navigation Card Action
    return this._executeCardAction(card);
  }

  // الـ Captain ينفذ الـ Map Action باختيار هدف
  resolveMapAction(captainId, targetId) {
    this._assertPhase(PHASES.MAP_ACTION);
    if (captainId !== this.captainId) throw new Error('فقط القبطان');
    const { action, hexId, card } = this.pending;
    const target = this.player(targetId);
    if (!target || !target.alive) throw new Error('هدف غير صالح');
    if (targetId === this.captainId) throw new Error('القبطان لا يختار نفسه');

    this.usedMapActions.add(hexId);
    let result = {};

    switch (action) {
      case C.MAP_ACTIONS.CABIN_SEARCH: {
        // القبطان يرى faction الهدف سراً، والهدف يصبح غير قابل للتحويل
        target.examined = true;
        result = { secretFor: this.captainId, info: { type: 'cabin_search', target: target.name, faction: target.faction } };
        this._log(`Cabin Search على ${target.name}`);
        break;
      }
      case C.MAP_ACTIONS.FLOGGING: {
        // النتيجة: كشف فريق واحد عشوائي "لا ينتمي إليه" اللاعب من بين الفريقين الآخرين
        target.examined = true;
        const isCult = target.faction === C.FACTIONS.CULT_LEADER || target.faction === C.FACTIONS.CULTIST;
        const all = ['pirate', 'sailor', 'cult'];
        const own = isCult ? 'cult' : target.faction;
        const others = all.filter(f => f !== own);
        const revealedNot = others[crypto.randomInt(2)];
        target.floggingResult = revealedNot; // معلومة عامة دائمة
        result = { public: { type: 'flogging', target: target.name, isNot: revealedNot,
          message: `🪢 الجلد: ${target.name} ليس من فريق ${revealedNot}` } };
        this._log(`Flogging: ${target.name} ليس من فريق ${revealedNot} (معلومة عامة)`);
        break;
      }
      case C.MAP_ACTIONS.OFF_WITH_TONGUE: {
        target.tongueCut = true;
        result = { public: { type: 'tongue', target: target.name,
          message: `🗡️ قُطع لسان ${target.name} — لا كلام ولا قبطانية بعد الآن` } };
        this._log(`قُطع لسان ${target.name} - لا كلام ولا قبطانية بعد الآن`);
        break;
      }
      case C.MAP_ACTIONS.FEED_THE_KRAKEN: {
        target.alive = false;
        target.eliminated = 'kraken';
        this._onEliminated(target);
        this._log(`${target.name} أُلقي للكراكن!`);
        // إذا كان قائد أتباع الطائفة → الطائفة تفوز فوراً
        if (target.faction === C.FACTIONS.CULT_LEADER) {
          return this._endGame(VICTORY.CULT, 'أُطعِم قائد أتباع الطائفة للكراكن');
        }
        result = { public: { type: 'kraken', target: target.name,
          message: `🐙 أُلقي ${target.name} للكراكن!` } };
        break;
      }
    }

    this.pending = null;
    const after = this._executeCardAction(card);
    // [E2] سرّان لشخصين في خطوة واحدة (فحص كابينة ثم مراسم الفحص): يُسلَّم كل واحد لصاحبه
    if (result.secretFor && after?.secretFor) return { ...after, first: result };
    return { ...result, ...after };
  }

  // ============ Navigation Card Actions ============

  // نهاية جولة الملاحة، بعد الحدث أو المراسم وقبل الخروج من الجولة:
  // [ف21] في جولة الورقة الصفراء تُتاح بطاقة الروحاني هنا، والأهلية والأرصدة تُحسب في هذه اللحظة
  _finishTurn() {
    if (this.phase !== PHASES.GAME_OVER && this.nav?.played?.color === 'yellow') {
      this.pending = null;
      if (this._checkPauseForCharacters('yellow_turn')) {
        this.phase = PHASES.CARD_ACTION;
        return {};
      }
    }
    return this._finishRound();
  }

  _executeCardAction(card) {
    switch (card.action) {
      case C.NAV_ACTIONS.DRUNK: {
        this._applyDrunk();
        return this._finishTurn();
      }
      case C.NAV_ACTIONS.ARMED: {
        const nav = this.player(this.navigatorId);
        // [إصلاح #14] من الاحتياطي العام؛ إن نفد فلا مسدس (ندرة فيزيائية)
        if (nav?.alive && this.generalSupply >= 1) { // [قرار 17] المستبعد لا يأخذ ولا يخسر، والمنقطع مثل غيره
          nav.guns += 1; this.generalSupply -= 1;
          this._log(`${nav.name} (Navigator) حصل على مسدس`);
        }
        return this._finishTurn();
      }
      case C.NAV_ACTIONS.DISARMED: {
        const nav = this.player(this.navigatorId);
        if (nav?.alive && nav.guns > 0) {
          const oldGuns = nav.guns;
          nav.guns = Math.max(0, nav.guns - 1);
          this.generalSupply += 1; // [إصلاح #14]
          console.log(`[GUNS] ${nav.name}: ${oldGuns} -> ${nav.guns} (Reason: disarmed)`);
          this._log(`${nav.name} (Navigator) فقد مسدساً (الرصيد: ${nav.guns})`);
        }
        return this._finishTurn();
      }
      case C.NAV_ACTIONS.MERMAID: {
        if (!this._hasOtherAlive()) return this._finishTurn();
        // القبطان يختار لاعباً يرى آخر 3 أوراق في الـ Deep Sea
        this.pending = { type: 'card_action', action: 'mermaid' };
        this.phase = PHASES.CARD_ACTION;
        return { cardAction: 'mermaid' };
      }
      case C.NAV_ACTIONS.TELESCOPE: {
        if (!this._hasOtherAlive()) return this._finishTurn();
        this.pending = { type: 'card_action', action: 'telescope', stage: 'pick_player' };
        this.phase = PHASES.CARD_ACTION;
        return { cardAction: 'telescope' };
      }
      case C.NAV_ACTIONS.CULT_UPRISING: {
        // المراسم تُنفَّذ في نهاية الملاحة
        return this._startCultRitual();
      }
      default:
        return this._finishTurn();
    }
  }

  _applyDrunk(reason = 'Drunk!') {
    // القبطان يفقد منصبه. الدور ينتقل مع عقارب الساعة لأول لاعب بأقل résumées
    // اللاعب مقطوع اللسان يُتجاهل عند تحديد القبطان عبر Drunk
    // [F11] استبعاد القبطان الحالي من حساب الحد الأدنى للـ résumées (قواعد ص14: "القبطان يفقد منصبه")
    const eligible = this.alivePlayers.filter(p => !p.tongueCut && p.id !== this.captainId);
    const minResumes = Math.min(...eligible.map(p => p.resumes.length));
    const capSeat = this.player(this.captainId).seat;
    const ordered = [...this.players]
      .sort((a, b) => a.seat - b.seat);
    // نبدأ من اللاعب التالي للقبطان مع عقارب الساعة
    const n = ordered.length;
    const startIdx = ordered.findIndex(p => p.seat === capSeat);
    for (let i = 1; i <= n; i++) {
      const cand = ordered[(startIdx + i) % n];
      if (cand.alive && !cand.tongueCut && cand.resumes.length === minResumes) {
        this.captainId = cand.id;
        this._log(`${reason} ${cand.name} هو القبطان الجديد`);
        return;
      }
    }
    // [إصلاح #12] لا مرشح بالحد الأدنى (مثلاً: القبطان وحده يملكه) →
    // القبطانية "يجب أن تنتقل": أول لاعب حي غير مقطوع اللسان مع عقارب الساعة
    for (let i = 1; i <= n; i++) {
      const cand = ordered[(startIdx + i) % n];
      if (cand.id !== this.captainId && cand.alive && !cand.tongueCut) {
        this.captainId = cand.id;
        this._log(`${reason} ${cand.name} هو القبطان الجديد (لا مرشح بالحد الأدنى)`);
        return;
      }
    }
    // الجميع ميت/مقطوع اللسان → يبقى القبطان (حالة قصوى)
    this._log('Drunk: لا بديل متاح - القبطان يبقى');
  }

  resolveMermaid(captainId, targetId) {
    if (this.pending?.action !== 'mermaid') throw new Error('غير متاح');
    if (captainId !== this.captainId) throw new Error('فقط القبطان');
    const target = this.player(targetId);
    if (!target || !target.alive) throw new Error('هدف غير صالح');
    // [إصلاح #4] "القبطان يختار لاعباً آخر" (قواعد ص14)
    if (targetId === this.captainId) throw new Error('القبطان لا يختار نفسه');
    // ملاحظة موثقة: إن كان في الـ Deep Sea أقل من 3 أوراق، تُعرض الموجودة فقط (القواعد صامتة)
    const last3 = this.discardPile.slice(-3);
    this.pending = null;
    const after = this._finishRound();
    this._log(`Mermaid: ${target.name} رأى آخر 3 أوراق في الـ Deep Sea`);
    return { secretFor: targetId, info: { type: 'mermaid', cards: shuffle(last3) }, ...after };
  }

  telescopePickPlayer(captainId, targetId) {
    if (this.pending?.action !== 'telescope' || this.pending.stage !== 'pick_player') throw new Error('غير متاح');
    if (captainId !== this.captainId) throw new Error('فقط القبطان');
    const target = this.player(targetId);
    if (!target || !target.alive) throw new Error('هدف غير صالح');
    // [إصلاح #4] "القبطان يختار لاعباً آخر" (قواعد ص14)
    if (targetId === this.captainId) throw new Error('القبطان لا يختار نفسه');
    this._assertNoLookoutPending();
    if (this.drawPile.length === 0) this._emergencyReshuffle();
    this.pending = { type: 'card_action', action: 'telescope', stage: 'decide', targetId };
    return { secretFor: targetId, info: { type: 'telescope', topCard: this.drawPile[0] } };
  }

  telescopeDecide(playerId, discard) {
    if (this.pending?.action !== 'telescope' || this.pending.stage !== 'decide') throw new Error('غير متاح');
    if (playerId !== this.pending.targetId) throw new Error('ليس دورك');
    if (typeof discard !== 'boolean') throw new Error('اختر: ترمي الورقة أو تبقيها'); // [N303]
    if (discard) {
      const c = this.drawPile.shift();
      this.discardPile.push(c);
      this._log('Telescope: رُميت الورقة العلوية في الـ Deep Sea');
    } else {
      this._log('Telescope: بقيت الورقة العلوية مكانها');
    }
    const { lookoutQueue } = this.pending;
    this.pending = null;
    return { ...this._finishRound(), ...this._openQueuedPeek(lookoutQueue) };
  }

  // [ف27] تُفحص الأهلية من جديد لحظة فتح المعاينة. المنقطع تبقى بطاقته له ويطلبها إذا رجع. السر لصاحبها وحده، ولا يعلم صاحب التلسكوب أنها بدأت
  _openQueuedPeek(playerId) {
    const p = playerId && this.player(playerId);
    if (!p?.alive || !p.connected || p.character?.id !== 'lookout' || p.character.revealed || this.phase === PHASES.GAME_OVER) return {};
    const { secretFor, info } = this.activateCharacter(playerId);
    return { secretFor, info };
  }

  // ============ مراسم الـ Cult ============

  // سطر عام واحد لنهاية أي مراسم، نُفّذت أم لا: لا يذكر لاعباً ولا فريقاً ولا سبباً
  _logRitualEnd() { this._log('انتهت المراسم'); }

  _startCultRitual() {
    const ritual = this.cultRitualDeck.pop();
    if (!ritual) {
      this._log('لا مراسم متبقية');
      return this._finishTurn();
    }
    const leader = this.players.find(p => p.faction === C.FACTIONS.CULT_LEADER);
    this._log(`Cult Uprising! كُشفت مراسم: ${ritual}`);
    // [إصلاح #9] قائد أتباع الطائفة خارج اللعبة (غرق/كراكن) → المراسم تُكشف وتُهدر بلا تنفيذ
    // (الميت ملزم بالصمت - قواعد ص12 - فلا يجوز له أداء مراسم)
    if (!leader || !leader.alive) {
      this._log('قائد أتباع الطائفة خارج اللعبة - المراسم تُهدر', true); // للراوي فقط
      this._logRitualEnd();
      return this._finishTurn();
    }
    this.phase = PHASES.CULT_RITUAL;
    this.pending = { type: 'cult_ritual', ritual };

    switch (ritual) {
      case C.CULT_RITUALS.GUNS_STASH:
        // قائد أتباع الطائفة يوزع 3 مسدسات سراً على أي لاعبين (بمن فيهم نفسه)
        return { ritual, actorId: leader?.id || null };
      case C.CULT_RITUALS.CULT_CABIN_SEARCH: {
        // قائد أتباع الطائفة يعرف سراً فرق فريق الملاحة الحالي
        // [إصلاح #11] الجولة لا تتقدم حتى يؤكد القائد اطلاعه (نافذة الـ30 ثانية - قواعد ص15)
        const team = [this.captainId, this.lieutenantId, this.navigatorId]
          .filter(Boolean)
          .map(id => { const p = this.player(id); return { name: p.name, faction: p.faction }; });
        // عضو رآه القائد هنا صار معروفاً له، فلا يُعرض عليه للتحويل
        for (const id of [this.captainId, this.lieutenantId, this.navigatorId]) this._leaderKnows(leader, this.player(id));
        this.pending = { type: 'cult_ritual', ritual, awaitingAck: true };
        return { ritual, secretFor: leader.id, info: { type: 'cult_cabin_search', team } };
      }
      case C.CULT_RITUALS.CONVERSION:
        // قائد أتباع الطائفة يحول لاعباً قابلاً للتحويل
        return { ritual, actorId: leader?.id || null };
    }
  }

  cultDistributeGuns(leaderId, allocations) {
    if (this.pending?.ritual !== C.CULT_RITUALS.GUNS_STASH) throw new Error('غير متاح');
    const leader = this.player(leaderId);
    if (!leader || leader.faction !== C.FACTIONS.CULT_LEADER) throw new Error('فقط قائد أتباع الطائفة');
    if (!leader.alive) throw new Error('قائد أتباع الطائفة خارج اللعبة'); // [إصلاح #9]
    // [N13][E6] كل شيء يُفحص قبل نقل أي مسدس: أعداد صحيحة موجبة، ولاعبون على السفينة، والمجموع ضمن الثلاثة والاحتياطي
    if (!allocations || typeof allocations !== 'object' || Array.isArray(allocations)) throw new Error('توزيع غير صالح');
    const gifts = Object.entries(allocations).map(([pid, n]) => {
      const p = this.player(pid);
      if (!p?.alive || !Number.isInteger(n) || n < 0) throw new Error('توزيع غير صالح');
      return { p, n };
    });
    const total = gifts.reduce((sum, g) => sum + g.n, 0);
    if (total > 3) throw new Error('3 مسدسات كحد أقصى');
    if (total > this.generalSupply) throw new Error('الاحتياطي العام لا يكفي'); // [إصلاح #14]
    for (const { p, n } of gifts) { p.guns += n; this.generalSupply -= n; }
    this._log('وُزّع مخبأ أسلحة الطائفة سراً');
    this._logRitualEnd();
    this.pending = null;
    return this._finishTurn();
  }

  cultConvert(leaderId, targetId) {
    if (this.pending?.ritual !== C.CULT_RITUALS.CONVERSION) throw new Error('غير متاح');
    const leader = this.player(leaderId);
    if (!leader || leader.faction !== C.FACTIONS.CULT_LEADER) throw new Error('فقط قائد أتباع الطائفة');
    if (!leader.alive) throw new Error('قائد أتباع الطائفة خارج اللعبة'); // [إصلاح #9]
    const target = this.player(targetId);
    if (!target || !target.alive) throw new Error('هدف غير صالح');
    if (target.examined) throw new Error('هذا اللاعب غير قابل للتحويل (خضع لفحص)');
    if (target === leader || leader.knownCultists?.some(q => q.id === target.id)) throw new Error('بالفعل في الطائفة');
    // [قرار الإغلاق 2] قد يكون العضو الأصلي في لعبة 11 الذي لا يعرفه القائد: يتعارفان، ولا يزيد أحد، ولا يُقال للقائد
    // ولا للبقية شيء مختلف. الراوي وحده يرى الفرق
    const joined = target.faction !== C.FACTIONS.CULTIST;
    target.faction = C.FACTIONS.CULTIST;
    target.knownCultLeader = leader.name; // [C02] Persistent Cultist Conversion
    this._leaderKnows(leader, target);

    this._log(joined ? 'تحويل سري: انضم عضو جديد للطائفة' : 'تحويل سري: اختار القائد عضو الطائفة الأصلي، ولم ينضم أحد', true);
    this._logRitualEnd();
    this.pending = null;
    const after = this._finishTurn();
    return { secretFor: targetId, info: { type: 'converted', leader: leader.name }, ...after };
  }

  _leaderKnows(leader, p) {
    if (p?.faction !== C.FACTIONS.CULTIST) return;
    leader.knownCultists ||= [];
    if (!leader.knownCultists.some(q => q.id === p.id)) leader.knownCultists.push({ id: p.id, name: p.name });
  }

  // [إصلاح #11] قائد أتباع الطائفة يؤكد انتهاءه من الاطلاع على فرق فريق الملاحة
  cultAckCabinSearch(leaderId) {
    if (this.pending?.ritual !== C.CULT_RITUALS.CULT_CABIN_SEARCH) throw new Error('غير متاح');
    const leader = this.player(leaderId);
    if (!leader || leader.faction !== C.FACTIONS.CULT_LEADER) throw new Error('فقط قائد أتباع الطائفة');
    this.pending = null;
    this._logRitualEnd();
    return this._finishTurn();
  }

  // [قرار 18] القائد وحده يتخطى، ولا يتخطى التحويل ما دام لاعب واحد قابلاً له
  cultSkipRitual(leaderId) {
    if (this.pending?.type !== 'cult_ritual') throw new Error('غير متاح');
    if (this.player(leaderId)?.faction !== C.FACTIONS.CULT_LEADER) throw new Error('فقط قائد أتباع الطائفة');
    if (!this._maySkipRitual()) throw new Error('يوجد لاعب يمكن تحويله - اختر واحداً');
    const why = this.pending.ritual === 'conversion' ? 'لا أحد قابل للتحويل - ' : '';
    this.pending = null;
    this._log(`${why}تخطّى قائد أتباع الطائفة المراسم`, true); // للراوي فقط
    this._logRitualEnd(); // [ف18]
    return this._finishTurn();
  }

  // ============ المرحلة 4: Off-Duty ونهاية الجولة ============

  _finishRound() {
    if (this.phase === PHASES.GAME_OVER) return { gameOver: true };

    // توزيع علامات Off-Duty حسب عدد اللاعبين عند بدء اللعبة
    // [C3] لمن أبحر فعلاً. جولة أنهاها الراوي قبل الإبحار لا تغيّر العلامات (قواعد: تُنقل بعد الملاحة فقط)
    const sailed = this.nav?.sailed;
    if (sailed) {
      for (const p of this.players) p.offDuty = false; // السابقون يعودون متاحين
      for (const r of C.offDutyRoles(this.startingPlayerCount)) {
        const p = this.player(sailed[r]);
        if (p?.alive) p.offDuty = true;
      }
    }

    if (!this.player(this.captainId)?.alive) this._applyDrunk('خلافة القبطان:');

    // إعادة تعيين الأدوار وتعديلات الجولة
    this.lieutenantId = null;
    this.navigatorId = null;
    this._returnHands();
    this.nav = null;
    this._closeOpenDecisions(); // [B10] سؤال من جولة منتهية لا يبقى مفتوحاً
    this.nextMutinyMods = this._freshMutinyMods();
    // [C16] ضمان إغلاق النافذة في نهاية الجولة (لأمان الحالة)
    this.afterAppointWindow = false;
    this.round++;
    this.phase = PHASES.APPOINT;
    this._log('انتهت الجولة - القبطان يعيّن فريقاً جديداً');
    this._checkPauseForCharacters('before_appoint');
    return { roundComplete: true };
  }

  _endGame(victory, reason = null) {
    // [N102] لعبة منتهية تبقى منتهية: لا سؤال ولا عرض ولا أوراق معلّقة
    this._returnHands();
    this._closeOpenDecisions();
    this.lookoutPending = null;
    this.phase = PHASES.GAME_OVER;
    this.winner = victory;
    this.winReason = reason || `وصلت السفينة إلى ${victory}`;
    this._log(`🏁 انتهت اللعبة: ${this.winReason}`);
    return { gameOver: true, winner: victory, factions: this.players.map(p => ({ name: p.name, faction: p.faction })) };
  }

  // ============ تفعيل بطاقات الشخصيات ============

  // هل يقبل السيرفر بطاقة من هذا النوع الآن، من جهة التوقيت وحده
  _cardTimeOk(p, def) {
    const t = def.timing;
    const inAppoint = this.phase === PHASES.APPOINT;
    const inLoyalty = this.phase === PHASES.LOYALTY_COMMIT;
    // [C05] نافذة after_reveal تقتصر على POST_REVEAL فقط — لا تتسرب إلى MUTINY_TIE
    const afterReveal = this.phase === PHASES.POST_REVEAL;
    const beforeDraw = inLoyalty || inAppoint; // قبل سحب الأوراق فعلياً
    // [C09] النافذة الصفراء تقتصر على الورقة الصفراء المشغولة فقط — لا تمتد لمراسم الطائفة المعلّق
    const yellowTurn = this.nav?.played?.color === 'yellow';

    return (t === 'anytime') ||
      (t === 'before_appoint' && inAppoint && !this.lieutenantId) ||
      // [C16] after_appoint تُقيّد بالعلم العابر afterAppointWindow — يُضبط عند التعيين ويُلغى عند أول commitGuns
      //       (يُزيل الفرع الميت C13: inAppoint && this.lieutenantId غير قابل للتحقق لأن appointTeam يقلب المرحلة تزامنياً)
      (t === 'after_appoint' && !!this.afterAppointWindow) ||
      (def.id === 'bosun' && this._bosunMaySwap()) || // [قرار 10] حتى سحب الأوراق
      this._isAskedNow(p.id) || // من سألته اللعبة عن بطاقته الآن يُقبل جوابه الآن [B1]
      (t === 'before_draw' && (beforeDraw || (def.id === 'archivist' && (this.phase === PHASES.NAV_CAPTAIN || this.phase === PHASES.NAV_LIEUTENANT)))) ||
      (t === 'after_reveal' && afterReveal) ||
      (t === 'yellow_turn' && yellowTurn);
  }

  // [B8][E12] ما يقدر صاحب البطاقة عليه الآن فعلاً: { usable, first?, second? } والقوائم معرّفات من يقبلهم السيرفر.
  // الصفحة تعرضها كما هي، والسيرفر يفحص من جديد عند التفعيل. قبل وقت البطاقة: usable = false، والأسماء الممكنة لمن يختار مبكراً
  _cardNow(p) {
    const ids = (ok) => this.alivePlayers.filter(ok).map(q => q.id);
    const other = (q) => q !== p, mods = this.nextMutinyMods;
    // [قرار 15] قبل كشف القبضات: من الأرصدة المعلنة وحدها. القائمة لا تقول من وضع مسدساته في قبضته
    const { shown, revealed } = this.mutiny || {}, secret = !!this.mutiny && !revealed;
    const free = (q) => (secret && q !== p ? (shown ? shown.guns.get(q.id) : q.guns) : this._getUncommittedGuns(q)) > 0;
    if (!p.alive || !p.character) return { usable: false };
    if (this._consultantMustRepick(p.id)) return { usable: true, first: this.appointableCrew().map(q => q.id) };
    const def = CHARACTER_BY_ID[p.character.id];
    const early = [PHASES.LOBBY, PHASES.GATHERING, PHASES.GAME_OVER].includes(this.phase);
    if (early || p.character.revealed) return { usable: false };
    const open = this._cardTimeOk(p, def), mutiny = this.mutiny;
    const when = (ok) => ({ usable: open && ok });
    const pick = (first, ok = true) => ({ usable: open && ok && first.length > 0, first });
    const pair = (first) => ({ usable: open && first.length > 1, first, second: first });
    switch (def.id) {
      case 'kleptomaniac': return this.voteOpen ? { usable: false } : pick(ids(q => other(q) && free(q)));
      case 'gunslinger': return when((shown ? shown.supply : this.generalSupply) > 0);
      case 'gunsmith': return when(free(p));
      case 'troublemaker': return pick(ids(q => !mutiny?.doubled.has(q.id)), !!mutiny);
      case 'peacemaker': return pick(ids(q => !mutiny?.pacified.has(q.id)), !!mutiny);
      case 'rabble_rouser': return when(!!mutiny && !mutiny.halved);
      case 'master_strategist': return when(!!mutiny && !mutiny.strategists.has(p.id));
      case 'instigator': return pick(ids(q => q.id !== this.captainId && (!revealed || this._canAddToFist(q) > 0)), !!mutiny); // [قرار الإغلاق 1] صاحبها مثل غيره
      case 'minstrel': return pair(ids(q => other(q) && q.id !== this.captainId && !mods.excluded.has(q.id)));
      case 'agitator': return pair(ids(q => other(q) && !mods.mustReveal.has(q.id)));
      case 'equalizer': return when(!mods.equalizer);
      case 'smuggler': return pick([this.captainId, this.lieutenantId].filter(id => id && !this.smugglerIds.has(id)));
      case 'archivist': {
        const drawn = [PHASES.NAV_CAPTAIN, PHASES.NAV_LIEUTENANT].includes(this.phase);
        const first = [this.captainId, this.lieutenantId].filter(id => id && (!drawn || this._handOf(id).length));
        return { usable: open && drawn && !this.archivistOffer && first.length > 0, first };
      }
      case 'consultant': return pick(this.appointableCrew().filter(q => other(q) && q.id !== mods.consultantLtPick).map(q => q.id));
      case 'bosun': return when(this._bosunMaySwap());
      case 'herbalist': {
        const first = this.players.filter(q => q.offDuty).map(q => q.id), second = ids(q => !q.offDuty);
        return { usable: open && first.length > 0 && second.length > 0, first, second };
      }
      case 'lookout': return when(!this.lookoutPending && this.pending?.lookoutQueue !== p.id);
      case 'mentor': return pick(ids(q => other(q) && q.character?.revealed));
      case 'spiritualist': return pair(ids(q => other(q) && free(q)));
      case 'debt_collector': return pick(ids(q => other(q) && free(q) && [this.captainId, this.lieutenantId, this.navigatorId].includes(q.id)));
      case 'chief_cook': return when(!mutiny?.commitments.size);
      default: return when(true);
    }
  }

  activateCharacter(playerId, payload = {}) {
    const p = this.player(playerId);
    if (!p || !p.alive) throw new Error('لاعب غير صالح');
    if ([PHASES.LOBBY, PHASES.GATHERING, PHASES.GAME_OVER].includes(this.phase)) throw new Error('البطاقات تُستخدم أثناء الرحلة فقط'); // [N8][N204]
    if (this._consultantMustRepick(playerId)) return this._consultantRepick(p, payload.ltId);
    const ch = p.character;
    if (!ch || ch.revealed) throw new Error('البطاقة مكشوفة بالفعل');
    const def = CHARACTER_BY_ID[ch.id];
    const setLastActivated = (infoText = '') => {
      this.lastActivatedCharacter = {
        playerId: playerId,
        playerName: p.name,
        characterId: ch.id,
        characterNameAr: def.nameAr,
        targetText: infoText,
        timestamp: Date.now()
      };
    };

    if (!this._cardTimeOk(p, def)) throw new Error(`توقيت غير صالح لبطاقة ${def.nameAr}`);

    // [C11] Validation-only preamble: لا تُغيّر أي حالة هنا قبل التحقق من النجاح.
    // costGun يُتحقق فقط من الكفاية؛ الدفع الفعلي يتم داخل الحالة gunsmith عند النجاح.
    if (def.costGun && this._getUncommittedGuns(p) < 1) throw new Error('تحتاج مسدساً خارج قبضتك لتفعيل هذه البطاقة'); // [C5]

    // انتقال الترتيب إلى: Validate → Execute → Reveal → Log (لكل حالة على حدة).
    switch (ch.id) {
      case 'kleptomaniac': {
        // [قرار 8][ف10] قبل فحص الهدف: الرفض واحد للجميع، فلا يُعرف منه ما في القبضات
        if (this.voteOpen) throw new Error('السرقة ممنوعة أثناء التصويت، إلى أن تُحسم النتيجة');
        const t2 = this.player(payload.targetId);
        if (!t2 || !t2.alive || t2.eliminated) throw new Error('هدف غير صالح');
        // لا يمكن سرقة النفس — "اختر لاعباً" يعني لاعباً آخر
        if (t2.id === playerId) throw new Error('لا يمكن سرقة النفس');
        // [C03] القاعدة (Character_Cards.md:9 — "Steal one gun"): الهدف يجب أن يملك ≥1 مسدس.
        // لا يُسمح بالاستهلاك الصامت للبطاقة دون سرقة فعلية.
        const targetAvailable = this._getUncommittedGuns(t2);
        if (targetAvailable < 1) throw new Error('الهدف لا يملك مسدسات غير ملتزم بها في التمرّد');
        const oldTargetGuns = t2.guns;
        t2.guns = Math.max(0, t2.guns - 1);
        p.guns += 1;
        console.log(`[GUNS] Kleptomaniac: ${t2.name} (${oldTargetGuns} -> ${t2.guns}) stolen by ${p.name}`);
        this._log(`[سلاح] سرقة مسدس من ${t2.name} (رصيده: ${t2.guns}) إلى ${p.name} (رصيده: ${p.guns})`);
        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${t2.name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        return {};
      }
      case 'gunslinger': {
        // [إصلاح #14] "خذ مسدسين من الاحتياطي العام" - يفشل إن لم يكف الاحتياطي
        const gunsToTake = Math.min(2, this.generalSupply);
        if (gunsToTake < 1) throw new Error('لا مسدسات كافية في الاحتياطي العام');
        p.guns += gunsToTake; this.generalSupply -= gunsToTake;
        ch.revealed = true;
        setLastActivated(`تأثير القدرة: سحب مسدسين من الاحتياطي العام`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        return {};
      }
      case 'gunsmith': {
        // [C11] الدفع والكشف في كتلة ذرية واحدة عند النجاح (costGun الوحيد).
        const oldGuns = p.guns;
        p.guns = Math.max(0, p.guns - 1); this.generalSupply += 1; // [إصلاح #14]
        console.log(`[GUNS] ${p.name}: ${oldGuns} -> ${p.guns} (Reason: gunsmith activation)`);
        this._log(`[سلاح] خصم مسدس لتفعيل صانع الأسلحة لـ ${p.name} (الرصيد: ${p.guns})`, this.voteOpen); // الأرصدة مثبتة أثناء التصويت
        ch.gunsmithActive = true;
        ch.revealed = true;
        setLastActivated(`تأثير القدرة: تجهيز وتذخير مسدس إضافي`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        return {};
      }
      case 'troublemaker': {
        if (!this.mutiny) throw new Error('لا تمرّد جارٍ');
        this._addMutinyTarget(this.mutiny.doubled, payload.targetId);
        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${this.player(payload.targetId).name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'peacemaker': {
        if (!this.mutiny) throw new Error('لا تمرّد جارٍ');
        this._addMutinyTarget(this.mutiny.pacified, payload.targetId);
        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${this.player(payload.targetId).name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'rabble_rouser': {
        if (!this.mutiny) throw new Error('لا تمرّد جارٍ');
        if (this.mutiny.halved) throw new Error(REPEATED);
        this.mutiny.halved = true;
        ch.revealed = true;
        setLastActivated('تأثير القدرة: تقليل متطلبات نجاح التمرد للنصف');
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'master_strategist': {
        if (!this.mutiny) throw new Error('لا تمرّد جارٍ');
        if (this.mutiny.strategists.has(playerId)) throw new Error(REPEATED);
        this.mutiny.strategists.add(playerId);
        ch.revealed = true;
        setLastActivated('تأثير القدرة: يسترجع مسدساته المكشوفة إذا لم يصبح القبطان');
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'minstrel': {
        const [a, b] = this._twoTargets(payload.targetIds);
        if (a === this.captainId || b === this.captainId) throw new Error('لا يمكن استبعاد القبطان');
        if ([a, b].some(id => this.nextMutinyMods.excluded.has(id))) throw new Error(SAME_TARGET);
        this.nextMutinyMods.excluded.add(a);
        this.nextMutinyMods.excluded.add(b);
        // [إصلاح #6] استبعاد المنشد يلغي إلزام المحرّض على نفس الهدف (قواعد ص16:
        // "اختيار لاعبي المنشد بلا تأثير") - يمنع تناقضاً يجعل الالتزام مستحيلاً
        this.nextMutinyMods.mustReveal.delete(a);
        this.nextMutinyMods.mustReveal.delete(b);
        ch.revealed = true;
        setLastActivated(`اللاعبين المستهدفين: ${this.player(a).name} و ${this.player(b).name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'agitator': {
        const [a, b] = this._twoTargets(payload.targetIds);
        if ([a, b].some(id => this.nextMutinyMods.mustReveal.has(id))) throw new Error(SAME_TARGET);
        // [إصلاح #6] اختيار القبطان أو مستبعدي المنشد بلا تأثير (لا يشاركون في المطيانة)
        const boundIds = [], skipped = [];
        for (const id of [a, b]) {
          if (id !== this.captainId && !this.nextMutinyMods.excluded.has(id)) {
            this.nextMutinyMods.mustReveal.add(id);
            boundIds.push(id);
          } else {
            const reason = (id === this.captainId) ? 'captain' : 'excluded';
            skipped.push({ id, reason });
          }
        }
        const parts = [];
        if (boundIds.length) parts.push(`مُلتزمون: ${boundIds.map(i=>this.player(i).name).join('، ')}`);
        if (skipped.length) {
          const sk = skipped.map(s => `${this.player(s.id).name} (${s.reason === 'captain' ? 'القبطان' : 'مستبعدٌ من المنشد'})`).join('، ');
          parts.push(`بلا تأثير: ${sk}`);
        }
        const summary = `المحرّض: ${parts.join(' — ') || 'لم يُلتزم أحد'}`;
        ch.revealed = true;
        setLastActivated(`اللاعبين المستهدفين: ${this.player(a).name} و ${this.player(b).name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}" — ${summary}`); // [C15] السجل الموحّد
        this._onCharacterActivated(playerId);
        return { notice: summary };
      }
      case 'equalizer':
        if (this.nextMutinyMods.equalizer) throw new Error(REPEATED);
        this.nextMutinyMods.equalizer = true;
        ch.revealed = true;
        setLastActivated('تأثير القدرة: التمرّد القادم يكفيه مسدس واحد، ولكل لاعب مسدس واحد كحد أقصى');
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      case 'smuggler': {
        // التأثير للاعب نفسه لا للدور: إن فقد دوره قبل السحب يبقى له، ولا ينتقل إلى من حلّ محله
        // المركز الفارغ (null) ليس هدفاً
        if (!payload.targetId || (payload.targetId !== this.captainId && payload.targetId !== this.lieutenantId))
          throw new Error('اختر القبطان أو المساعد');
        if (this.smugglerIds.has(payload.targetId)) throw new Error('هذا اللاعب ينتظر أوراق المهرّب أصلاً - اختر غيره');
        this.smugglerIds.add(payload.targetId);
        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${this.player(payload.targetId).name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'archivist': {
        if (this.phase !== PHASES.NAV_CAPTAIN && this.phase !== PHASES.NAV_LIEUTENANT)
          throw new Error('يُفعَّل الأرشيفي فقط أثناء مرحلة الملاحة');
        // [C4] من اختار ورقته لم تعد في يده أوراق. [قرار 11] الأرشيفي يجوز له اختيار نفسه
        if (!this._handOf(payload.targetId).length) throw new Error('اختر القبطان أو المساعد ما دامت أوراقه في يده');
        if (this.archivistOffer) throw new Error('العرض السابق لم يُجب بعد');
        this.archivistOffer = { targetId: payload.targetId, offeredById: playerId };
        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${this.player(payload.targetId).name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return { promptFor: payload.targetId, info: { type: 'archivist_offer', from: p.name, archivistId: p.id } };
      }
      case 'consultant': {
        const lt = this.player(payload.ltId);
        if (!lt || !this.appointableCrew().includes(lt))
          throw new Error('اختيار المساعد غير صالح');
        if (this.nextMutinyMods.consultantLtPick === payload.ltId) throw new Error(SAME_TARGET);
        this.nextMutinyMods.consultantLtPick = payload.ltId;
        this.nextMutinyMods.consultantId = playerId;
        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${this.player(payload.ltId).name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'bosun': {
        if (!this._bosunMaySwap()) throw new Error('لا يمكن تبديل الشارتين الآن');
        [this.lieutenantId, this.navigatorId] = [this.navigatorId, this.lieutenantId];
        ch.revealed = true;
        setLastActivated('تأثير القدرة: مبادلة شارتي المساعد والملاح');
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}" — رئيس البحّارة بادل الشارتين`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'herbalist': {
        const from = this.player(payload.fromId), to = this.player(payload.toId);
        if (!from?.offDuty || !to || !to.alive || to.offDuty) throw new Error('نقل غير صالح');
        from.offDuty = false; to.offDuty = true;
        ch.revealed = true;
        setLastActivated(`اللاعبين المستهدفين: ${from.name} و ${to.name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        this._refreshConsultantPick();
        return {};
      }
      case 'lookout': {
        if (payload.decide !== undefined && !['keep', 'discard'].includes(payload.decide)) throw new Error('اختر: ترمي الورقة أو تبقيها'); // [N303]
        if (payload.decide !== undefined && this.lookoutPending?.playerId !== playerId) throw new Error('لا توجد معاينة معلقة - فعّل البطاقة أولاً');
        if (this.drawPile.length === 0) this._emergencyReshuffle();
        if (payload.decide === undefined) {
          // مرحلة 1: إظهار الورقة سراً للمفعّل (تُستكمل بطلب ثانٍ مع decide)
          // [إصلاح #7] نربط الورقة المعروضة؛ عمليات سحب الأوراق محجوبة حتى القرار
          // [C11] لا كشف في الخطوة 1 — البطاقة تبقى مقلوبة حتى القرار في الخطوة 2.
          if (this.lookoutPending && this.lookoutPending.playerId !== playerId)
            throw new Error('مراقب آخر لم يحسم قراره بعد');
          // [N6] ورقة التلسكوب التي رآها صاحب القرار تبقى مكانها حتى يقرّر
          // [ف27] فتنتظر المعاينة وتبدأ وحدها بعده. الطلب جزء من القرار المعلّق وينتهي معه
          if (this.pending?.action === 'telescope' && this.pending.stage === 'decide') {
            this.pending.lookoutQueue = playerId;
            return { notice: 'معاينتك تبدأ وحدها بعد قرار التلسكوب' };
          }
          const top = this.drawPile[0];
          this.lookoutPending = { playerId, card: top };
          return { secretFor: playerId, info: { type: 'lookout', topCard: top }, needsDecision: true };
        }
        // مرحلة 2: القرار - يجب أن تكون الورقة هي نفسها التي عُرضت
        if (this.drawPile[0] !== this.lookoutPending.card) {
          this._closePeek();
          return { notice: 'تغيّرت أعلى ورقة - أُلغيت المعاينة، فعّل البطاقة من جديد' };
        }
        if (payload.decide === 'discard') {
          this.discardPile.push(this.drawPile.shift());
        }
        this.lookoutPending = null;
        ch.revealed = true; // [C11] الكشف فقط عند اكتمال القرار
        setLastActivated(`تأثير القدرة: معاينة وقرر ${payload.decide === 'discard' ? 'رمي' : 'إبقاء'} الورقة العلوية`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'mentor': {
        const t2 = this.player(payload.targetId);
        if (!t2?.alive || !t2.character?.revealed) throw new Error('بطاقة الهدف ليست مكشوفة');
        t2.character.revealed = false;
        t2.character.gunsmithActive = false;
        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${t2.name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._askAgain(t2);
        return {};
      }
      case 'spiritualist': {
        const [a, b] = payload.targetIds || [];
        const recv = this.player(payload.receiverId);
        if (!a || !b || !recv?.alive) throw new Error('اختر لاعبَين ومستلماً');
        if (a === b) throw new Error('اختر لاعبَين مختلفين'); // [C07/C11]
        // القاعدة (Character_Cards.md:77 — "Both players must give one gun"):
        // كلا المُختارَين بحاجة إلى ≥1 مسدس؛ لا يُسمح بالدفع الجزئي الصامت.
        const qa = this.player(a), qb = this.player(b);
        if (!qa?.alive || !qb?.alive) throw new Error('لاعب غير صالح');
        if (this._getUncommittedGuns(qa) < 1 || this._getUncommittedGuns(qb) < 1)
          throw new Error('كلا اللاعبَين يجب أن يملكا مسدساً واحداً على الأقل غير ملتزم به في التمرّد');
        for (const id of [a, b]) {
          const q = this.player(id);
          if (q && q.guns > 0) {
            const oldGuns = q.guns;
            q.guns = Math.max(0, q.guns - 1); recv.guns += 1;
            console.log(`[GUNS] Spiritualist: ${q.name} (${oldGuns} -> ${q.guns}) to ${recv.name}`);
            this._log(`[سلاح] تأثير الروحاني: خصم مسدس من ${q.name} (الرصيد: ${q.guns}) إلى ${recv.name}`);
          }
        }
        ch.revealed = true;
        setLastActivated(`اللاعبين المستهدفين: ${qa.name} و ${qb.name} (لصالح ${recv.name})`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}" — انتقل مسدس من ${qa.name} وآخر من ${qb.name} إلى ${recv.name}`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'debt_collector': {
        const t2 = this.player(payload.targetId);
        const team = [this.captainId, this.lieutenantId, this.navigatorId].filter(Boolean);
        if (!team.includes(payload.targetId)) throw new Error('الهدف ليس في فريق الملاحة');
        let availableToGive = this._getUncommittedGuns(t2);
        if (availableToGive < 1) throw new Error('المستهدف لا يملك مسدسات غير ملتزم بها ليدفع ديونه');
        // [غموض موثق #16] عند عجز الهدف عن الدفع للجميع: التفسير المعتمد =
        // دفع جزئي بترتيب الأدوار (قبطان ثم Lieutenant ثم Navigator) حتى نفاد المسدسات
        for (const id of team) {
          if (id !== payload.targetId && availableToGive > 0 && t2.guns > 0) {
            availableToGive--;
            const oldGuns = t2.guns;
            t2.guns = Math.max(0, t2.guns - 1);
            const rx = this.player(id);
            rx.guns += 1;
            console.log(`[GUNS] Debt Collector: ${t2.name} (${oldGuns} -> ${t2.guns}) to ${rx.name}`);
            this._log(`[سلاح] جابي الديون: خصم مسدس من ${t2.name} (الرصيد: ${t2.guns}) إلى ${rx.name}`);
          }
        }
        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${t2.name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        this._onCharacterActivated(playerId);
        return {};
      }
      case 'chief_cook': {
        // [C08] كبير الطهاة يستثني القبطان الحالي من بحث أقل résumés — منطق _applyDrunk
        //       صحيح (p.id !== this.captainId في فلتر المؤهلين) ومطابق لقواعد بطاقة #15.
        // [غموض موثق #18] التفسير المعتمد: تُفعَّل بعد التعيين وقبل أن يبدأ أي لاعب
        // بوضع مسدساته - يمنع تصفير مطيانة جارية فعلياً
        if (this.mutiny && this.mutiny.commitments.size > 0)
          throw new Error('لا يمكن تفعيل كبير الطهاة بعد بدء سؤال الولاء');
        this._applyDrunk(); // نفس منطق أقل résumés مع عقارب الساعة
        // القبطان الجديد يعيّن فريقاً جديداً
        this.lieutenantId = null; this.navigatorId = null;
        this.phase = PHASES.APPOINT;
        this.mutiny = null;
        ch.revealed = true;
        setLastActivated('تأثير القدرة: كبير الطهاة - إلغاء وتغيير فريق الملاحة');
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}"`);
        // [B6] الفريق أُلغي: أسئلته تُغلق ولا تُستهلك بطاقة عليه، ثم يبدأ التعيين الجديد بأسئلته كأي تعيين.
        // ما فُعّل قبلها يبقى أثره كما هو ولا يتكرر.
        this.pausedForCharacters = null;
        this.afterAppointWindow = false;
        this._checkPauseForCharacters('before_appoint');
        this._refreshConsultantPick();
        return {};
      }
      case 'instigator': {
        const target = this.player(payload.targetId);
        if (!target || !target.alive) throw new Error('هدف غير صالح');
        if (payload.targetId === this.captainId) throw new Error('لا يمكن اختيار القبطان');
        if (!this.mutiny) throw new Error('لا تمرّد جارٍ');
        
        // [قرار 5][ف9] يُضاف ما بقي عند الهدف وما يسمح به الحد. من وصل حدّه يُرفض دون استهلاك البطاقة أو تغيير أي رصيد
        const added = this._canAddToFist(target);
        if (added < 1) {
          throw new Error(this._getUncommittedGuns(target) < 1
            ? 'الهدف لا يملك مسدسات خارج قبضته - اختر لاعباً آخر'
            : 'الهدف وصل حدّه في هذا التمرّد - اختر لاعباً آخر');
        }
        // [A5] المضاف يبقى ضمن رصيد صاحبه مثل صوته، ويُخصم مرة واحدة عند الحسم إن نجح التمرّد
        this.mutiny.commitments.set(target.id, (this.mutiny.commitments.get(target.id) || 0) + added);
        this.mutiny.forced.set(target.id, (this.mutiny.forced.get(target.id) || 0) + added);

        ch.revealed = true;
        setLastActivated(`اللاعب المستهدف: ${target.name}`);
        this._log(`${p.name} فعّل بطاقة "${def.nameAr}" على ${target.name}. أُضيف إلى قبضته: ${added}`);
        
        this._onCharacterActivated(playerId);
        return {
          secretFor: payload.targetId,
          info: { type: 'instigator_forced', gunsTaken: added }
        };
      }
      default:
        // [C11] حالة غير معروفة: لا نكشف البطاقة من باب الأمان.
        throw new Error(`بطاقة غير مدعومة: ${def.nameAr}`);
    }
  }

  // لاعبان مختلفان على السفينة، يُفحصان معاً قبل أن يتغيّر أي شيء [N3]
  _twoTargets(ids) {
    const [a, b] = Array.isArray(ids) ? ids : [];
    if (!this.player(a)?.alive || !this.player(b)?.alive) throw new Error('اختر لاعبَين');
    if (a === b) throw new Error('اختر لاعبَين مختلفين');
    return [a, b];
  }

  // الهدف يرد على عرض الأرشيفي
  archivistRespond(targetId, accept) {
    if (!this.archivistOffer) throw new Error('لا يوجد عرض أرشيفي معلّق');
    if (this.archivistOffer.targetId !== targetId) throw new Error('لست المستهدف');
    if (typeof accept !== 'boolean') throw new Error('اختر: تستبدل أوراقك أو تحتفظ بها'); // [N303]
    if (accept) {
      this.archivistRedraw(targetId);
    }
    this.archivistOffer = null;
    return { ok: true, accepted: accept };
  }

  // ============ إيقاف اللعبة للشخصيات ============

  // هل يُسأل صاحب هذه البطاقة في هذه اللحظة؟ لا سؤال بلا حركة ممكنة [B11].
  // last_swap = آخر فرصة لرئيس البحّارة قبل السحب مباشرة [ف20]
  _isAskedAt(p, timing) {
    const id = p.character.id;
    if (timing === 'last_swap') return id === 'bosun' && this._bosunMaySwap();
    if (CHARACTER_BY_ID[id]?.timing !== timing) return false;
    switch (id) {
      case 'smuggler': case 'archivist': {
        const navigating = this.phase === PHASES.NAV_CAPTAIN || this.phase === PHASES.NAV_LIEUTENANT;
        return id === (navigating ? 'archivist' : 'smuggler');
      }
      case 'bosun': return this._bosunMaySwap();
      case 'herbalist': return this.alivePlayers.some(q => q.offDuty) && this.alivePlayers.some(q => !q.offDuty);
      case 'consultant': return this.appointableCrew().some(q => q.id !== this.nextMutinyMods.consultantLtPick);
      // [ف24] تبقى زوج قانوني واحد على الأقل، وإلا لا حركة ممكنة
      case 'minstrel': case 'agitator': return this._cardNow(p).first.length >= 2;
      case 'equalizer': return !this.nextMutinyMods.equalizer; // [ف28] أثرها قائم: لا حركة ممكنة
      case 'rabble_rouser': return !this.mutiny.halved;
      case 'master_strategist': return !this.mutiny.strategists.has(p.id);
      case 'instigator': return this.alivePlayers.some(q => q.id !== this.captainId && this._canAddToFist(q) > 0);
      case 'spiritualist': return this.alivePlayers.filter(q => q.id !== p.id && q.guns > 0).length >= 2;
      default: return true;
    }
  }

  // [قرار 9] بطاقة أعادها الموجّه: تُسأل الآن إن كان وقتها مفتوحاً الآن، وإلا ففي وقتها القادم كأي بطاقة
  _askAgain(p) {
    if (!p.alive || this._isAbsent(p)) return;
    const now = this.pausedForCharacters?.timing;
    if (p.character.id === 'bosun') { // نافذته أوسع من بقية البطاقات: من التعيين حتى السحب
      if (!this._bosunMaySwap()) return;
      // قبل السحب مباشرة: هو أولاً، ثم المهرّب عن الفريق النهائي، ثم معاينة المراقب إن بقيت مفتوحة
      if (now === 'before_draw' || now === 'peek') return this._openQuestion('last_swap', [p.id]);
    } else {
      const timing = { peek: 'before_draw', consultant_repick: 'before_appoint' }[now] || now || this._openWindow();
      if (!timing || !this._isAskedAt(p, timing)) return;
      if (!now) return this._openQuestion(timing, [p.id]);
    }
    if (!now) return this._openQuestion('after_appoint', [p.id]);
    this._ask([p.id]);
  }

  _openWindow() {
    if (this.phase === PHASES.APPOINT) return this.lieutenantId || this.pending ? null : 'before_appoint';
    if (this.afterAppointWindow) return 'after_appoint';
    if (this.phase === PHASES.POST_REVEAL && this.mutiny) return 'after_reveal';
    if (this.phase === PHASES.NAV_CAPTAIN || this.phase === PHASES.NAV_LIEUTENANT) return 'before_draw';
    return null;
  }

  _isAskedNow(playerId) { return this.pausedForCharacters?.decisions[playerId] === 'pending'; }

  // [قرار 10] من التعيين حتى السحب، والفريق المعيَّن ما زال قائماً. [ف11] ليس في ملاحة الطوارئ
  _bosunMaySwap() {
    return !!this.lieutenantId && !!this.navigatorId && !this.isEmergencyNav && !this.pending &&
      (this.phase === PHASES.LOYALTY_COMMIT || this.phase === PHASES.POST_REVEAL);
  }

  _checkPauseForCharacters(timing) {
    if (this.pausedForCharacters) return true;

    const pendingPlayers = this.players.filter(p => 
      p.alive && 
      !this._isAbsent(p) && // انتهت مهلته: يُتجاوز فوراً [ف2] بلا سؤال يكشف للجميع أن لديه بطاقة لهذا الوقت
      p.character && 
      !p.character.revealed && 
      this._isAskedAt(p, timing)
    );

    const eligiblePlayers = pendingPlayers;

    if (eligiblePlayers.length === 0) {
      return false;
    }

    this._openQuestion(timing, eligiblePlayers.map(p => p.id));
    return true;
  }

  // رقم السؤال يصل صاحبه فقط: «تخطٍّ» من صفحة قديمة لا يجيب عن سؤال أحدث
  _openQuestion(timing, playerIds) {
    this.pausedForCharacters = { timing, decisions: {}, numbers: {} };
    this._ask(playerIds);
  }

  _ask(playerIds) {
    for (const id of playerIds) {
      this.questionNo = (this.questionNo || 0) + 1;
      this.pausedForCharacters.decisions[id] = 'pending';
      this.pausedForCharacters.numbers[id] = this.questionNo;
    }
    this._logCardWait();
  }

  // [قرار 14] للجميع: نص محايد واحد. الأسماء والتوقيت في سجل الراوي فقط، لأن التوقيت وحده يكشف البطاقة أحياناً
  _logCardWait() {
    this._log('بانتظار قرار بطاقة');
    this._log(`بانتظار: ${this._awaitedHolders().map(h => `${h.name} (${h.card})`).join('، ')}`, true);
  }

  _awaitedHolders() {
    if (!this.pausedForCharacters) return [];
    return Object.entries(this.pausedForCharacters.decisions)
      .filter(([, status]) => status === 'pending')
      .map(([pid]) => {
        const p = this.player(pid);
        return { id: pid, name: p.name, card: CHARACTER_BY_ID[p.character?.id]?.nameAr };
      });
  }

  skipCharacterDecision(playerId, quiet = false, q = undefined) {
    if (!this.pausedForCharacters) throw new Error('اللعبة ليست متوقفة لقرار شخصية');
    if (q !== undefined && q !== this.pausedForCharacters.numbers[playerId]) throw new Error('هذا السؤال انتهى، راجع شاشتك');
    if (this.pausedForCharacters.decisions[playerId] !== 'pending') {
      throw new Error('ليس لديك قرار معلق');
    }
    // رأى الورقة: تخطّي قراره يعني إبقاءها مكانها، والبطاقة استُخدمت
    if (this.pausedForCharacters.timing === 'peek' && this.lookoutPending?.playerId === playerId)
      return this.activateCharacter(playerId, { decide: 'keep' });
    this.pausedForCharacters.decisions[playerId] = 'skipped';
    const p = this.player(playerId);
    this._log(quiet ? `الخادم تخطى بطاقة ${p.name} المنقطع` : `${p.name} تخطى فرصة استخدام بطاقته`, true); // للراوي فقط
    this._checkPauseResolution();
    return {};
  }

  _checkPauseResolution() {
    if (!this.pausedForCharacters) return;
    const hasPending = Object.values(this.pausedForCharacters.decisions).some(status => status === 'pending');
    if (!hasPending) {
      const timing = this.pausedForCharacters.timing;
      this.pausedForCharacters = null;
      this._log('استؤنفت اللعبة');

      if (timing === 'last_swap') this._askSmugglerThenDraw();
      if (timing === 'yellow_turn') this._finishRound();
      this._openVote();
      if (timing === 'before_draw' && this.phase !== PHASES.NAV_CAPTAIN && this.phase !== PHASES.NAV_LIEUTENANT) {
        this._drawAfterPeek();
      }
      if (timing === 'peek') this._drawAfterPeek();
      this._refreshConsultantPick();
    }
  }

  // [قرار 3] اختيار المستشار ملزم ما دام صالحاً [ف5]؛ إن لم يعد صالحاً يختار المستشار من جديد
  _refreshConsultantPick() {
    const mods = this.nextMutinyMods;
    if (!mods.consultantLtPick || this.pausedForCharacters || this.pending) return;
    if (this.phase !== PHASES.APPOINT || this.lieutenantId) return;
    const pool = this.appointableCrew();
    if (pool.some(p => p.id === mods.consultantLtPick)) return;
    mods.consultantLtPick = null;
    if (!this.player(mods.consultantId)?.alive || !pool.length) return;
    this._log('اختيار المستشار لم يعد صالحاً - يختار من جديد', true); // للراوي فقط
    this._openQuestion('consultant_repick', [mods.consultantId]);
  }

  _consultantMustRepick(playerId) {
    return this.pausedForCharacters?.timing === 'consultant_repick' && playerId === this.nextMutinyMods.consultantId && this._isAskedNow(playerId);
  }

  _consultantRepick(p, ltId) {
    const lt = this.player(ltId);
    if (!lt || !this.appointableCrew().includes(lt)) throw new Error('اختيار المساعد غير صالح');
    this.nextMutinyMods.consultantLtPick = ltId;
    this._log(`المستشار ${p.name} اختار مساعداً جديداً: ${lt.name}`);
    this._onCharacterActivated(p.id);
    return {};
  }

  _onCharacterActivated(playerId) {
    if (this.pausedForCharacters && this.pausedForCharacters.decisions[playerId] === 'pending') {
      this.pausedForCharacters.decisions[playerId] = 'activated';
      this._checkPauseResolution();
    } else if (CHARACTER_BY_ID[this.player(playerId).character.id].timing === 'after_appoint') {
      this._openVote();
    }
  }

  triggerStartNavigation() {
    // رئيس البحّارة أولاً: التبديل يغيّر من هو المساعد، فيختار المهرّب بعده من الفريق النهائي
    if (!this._checkPauseForCharacters('last_swap')) this._askSmugglerThenDraw();
  }

  _askSmugglerThenDraw() {
    if (!this._checkPauseForCharacters('before_draw')) this._drawAfterPeek();
  }

  // [E11] المراقب فتح الورقة العلوية أثناء سؤال غيره: السحب ينتظر قراره كأي قرار بطاقة
  _drawAfterPeek() {
    if (this.lookoutPending) this._openQuestion('peek', [this.lookoutPending.playerId]);
    else this._startNavigation();
  }

  // انتهت المعاينة بلا قرار: لا يبقى أحد ينتظرها
  _closePeek() {
    const holder = this.lookoutPending?.playerId;
    this.lookoutPending = null;
    if (holder) this._onCharacterActivated(holder);
  }

  // ============ اللاعب المنقطع (قرارات 1 و2 و18، ف1-ف3) ============
  // الخادم يضبط graceOver فقط بعد التحقق من الاتصال وانتهاء المهلة. هنا يُنفَّذ أقل إجراء
  // قانوني لكل قرار تنتظره اللعبة من لاعب غائب. كل خطوة تغيّر الحالة، فلا تتكرر مرتين.

  _isAbsent(p) { return !!p && p.alive && !p.connected && p.graceOver === true; }

  // ينفّذ كل ما تنتظره اللعبة من الغائبين ويُرجع النتائج لتسليمها لأصحابها
  runOfflineFallbacks() {
    const results = [];
    for (let guard = 0; guard < 300; guard++) {
      // لا أحد حاضر = لا أحد ينتظر: اللعبة تقف كما هي حتى يرجع لاعب
      if (!this.players.some(p => p.alive && p.connected)) break;
      const step = this._nextOfflineStep();
      if (!step) break;
      try {
        const result = step();
        if (result) results.push(result);
      } catch (e) { console.error('[offline] step failed:', e.message); break; } // تُسلَّم النتائج السابقة ولا تدور الحلقة
    }
    return results;
  }

  _nextOfflineStep() {
    const pick = (list) => list[crypto.randomInt(list.length)];
    const absent = (id) => this._isAbsent(this.player(id));
    if (this.phase === PHASES.LOBBY || this.phase === PHASES.GAME_OVER) return null;
    if (this.phase === PHASES.GATHERING) {
      const p = this.narratorId ? null : this.players.find(q => this._isAbsent(q) && !this.readyPlayers.has(q.id));
      return p ? () => this.toggleReady(p.id) : null;
    }
    // بطاقة المراقب: تبقى الورقة مكانها
    if (this.lookoutPending && absent(this.lookoutPending.playerId)) {
      const { playerId, card } = this.lookoutPending;
      if (this.drawPile[0] !== card) return () => { this._closePeek(); };
      return () => this.activateCharacter(playerId, { decide: 'keep' });
    }
    if (this.pausedForCharacters) { // سؤال بطاقة: تخطٍّ. وننتظر بقية الحاضرين
      const id = Object.entries(this.pausedForCharacters.decisions).find(([pid, st]) => st === 'pending' && absent(pid))?.[0];
      return id ? () => this.skipCharacterDecision(id, true) : null;
    }
    if (this.archivistOffer && absent(this.archivistOffer.targetId)) {
      const { targetId } = this.archivistOffer;
      return () => { this.archivistRespond(targetId, false); };
    }

    const cap = this.captainId, capAbsent = absent(cap);
    const others = this.alivePlayers.filter(p => p.id !== cap);
    // قرارات تسحب أوراقاً لا تُنفَّذ ولاعب حاضر يعاين الورقة العلوية
    const mayDraw = !this.lookoutPending;
    const acting = (role, fn) => () => {
      this._log(`الخادم تصرّف بدلاً من ${role} المنقطع`, false, ''); // أدوار معلنة فقط — لا يُذكر أبداً عن صاحب بطاقة أو قائد الطائفة
      return fn();
    };

    switch (this.phase) {
      case PHASES.APPOINT: {
        if (!capAbsent) return null;
        if (this.pending?.type === 'emergency_navigator') {
          const list = others.filter(p => p.id !== this.lieutenantId);
          return mayDraw && list.length ? acting('القبطان', () => this.setEmergencyNavigator(cap, pick(list).id)) : null;
        }
        const pin = this.nextMutinyMods.consultantLtPick;
        if (others.length === 0) return mayDraw ? acting('القبطان', () => this.appointTeam(cap)) : null;
        if (others.length === 1) {
          const id = others[0].id, asLt = pin === id || crypto.randomInt(2) === 0;
          return acting('القبطان', () => this.appointTeam(cap, asLt ? id : undefined, asLt ? undefined : id));
        }
        const pool = this.appointableCrew().map(p => p.id);
        const lt = pool.includes(pin) ? pin : pick(pool);
        return acting('القبطان', () => this.appointTeam(cap, lt, pick(pool.filter(id => id !== lt))));
      }
      case PHASES.LOYALTY_COMMIT: {
        const p = others.find(q => this._isAbsent(q) && !this.mutiny.commitments.has(q.id));
        if (p) return () => this.commitGuns(p.id, this._voteLimits(p).min);
        return capAbsent && this.allCommitted ? acting('القبطان', () => { this.revealMutiny(); }) : null;
      }
      case PHASES.POST_REVEAL:
        return capAbsent && mayDraw ? acting('القبطان', () => { this.resolveMutinyOutcome(); }) : null;
      case PHASES.MUTINY_TIE: {
        const id = this.mutiny.tieChooser;
        return absent(id) ? () => { this.resolveTieDrop(id, pick(this.mutiny.tieQueue)); } : null;
      }
      case PHASES.NAV_CAPTAIN:
        return capAbsent ? acting('القبطان', () => this.captainChoose(cap, crypto.randomInt(this.nav.captainCards.length))) : null;
      case PHASES.NAV_LIEUTENANT:
        return absent(this.lieutenantId) ? acting('المساعد', () => this.lieutenantChoose(this.lieutenantId, crypto.randomInt(this.nav.ltCards.length))) : null;
      case PHASES.NAV_NAVIGATOR: // لا يقفز الغائب من السفينة أبداً
        return absent(this.navigatorId) ? acting('الملّاح', () => this.navigatorChoose(this.navigatorId, crypto.randomInt(this.nav.logbook.length))) : null;
      case PHASES.MAP_ACTION:
        if (!capAbsent) return null;
        if (this.pending.action === C.MAP_ACTIONS.FEED_THE_KRAKEN) {
          // لا بد من خليفة يصلح قبطاناً، وإلا بقيت اللعبة بلا قبطان: ننتظر ولا نستبعد أحداً
          return others.some(p => !p.tongueCut) ? () => this._feedAbsentCaptain() : null;
        }
        return acting('القبطان', () => this.resolveMapAction(cap, pick(others).id));
      case PHASES.CARD_ACTION: {
        if (!this.pending) return null;
        const { action, stage, targetId } = this.pending;
        if (action === 'mermaid') return capAbsent ? acting('القبطان', () => this.resolveMermaid(cap, pick(others).id)) : null;
        if (action === 'telescope' && stage === 'pick_player') return capAbsent && mayDraw ? acting('القبطان', () => this.telescopePickPlayer(cap, pick(others).id)) : null;
        if (action === 'telescope') return absent(targetId) ? () => this.telescopeDecide(targetId, false) : null;
        return null;
      }
      case PHASES.CULT_RITUAL: {
        const leader = this.players.find(p => p.faction === C.FACTIONS.CULT_LEADER);
        if (!this._isAbsent(leader)) return null;
        switch (this.pending?.ritual) {
          case C.CULT_RITUALS.CULT_CABIN_SEARCH: return () => this.cultAckCabinSearch(leader.id);
          case C.CULT_RITUALS.GUNS_STASH: return () => {
            const allocations = {};
            for (let i = Math.min(3, this.generalSupply); i > 0; i--) {
              const id = pick(this.alivePlayers).id;
              allocations[id] = (allocations[id] || 0) + 1;
            }
            return this.cultDistributeGuns(leader.id, allocations);
          };
          case C.CULT_RITUALS.CONVERSION: {
            const list = this.convertiblePlayers(); // [قرار 18] لا تخطٍّ ما دام أحد مؤهلاً
            return () => list.length ? this.cultConvert(leader.id, pick(list).id) : this.cultSkipRitual(leader.id);
          }
        }
        return null;
      }
    }
    return null;
  }

  _maySkipRitual() { return this.pending?.ritual !== C.CULT_RITUALS.CONVERSION || !this.convertiblePlayers().length; }

  // من يبدو للقائد قابلاً للتحويل: حي، ولم يُفحص علناً، وليس هو ولا عضواً يعرفه. منها القائمة والتخطي والفحص والحركة الآلية معاً،
  // فلا يكشف أي منها العضو الأصلي في لعبة 11 (الكتيب: لا يعرفان بعضهما في البداية) [قرار الإغلاق 2]
  convertiblePlayers() {
    const leader = this.players.find(p => p.faction === C.FACTIONS.CULT_LEADER), known = new Set((leader?.knownCultists || []).map(q => q.id));
    return this.alivePlayers.filter(p => p !== leader && !p.examined && !known.has(p.id));
  }

  // [ف1] استثناء رقمي اعتمده المالك، ليس من الكتيب: القبطان المنقطع على مساحة الكراكن يُستبعد هو نفسه
  // بدلاً من لاعب حاضر عشوائي. القبطان المتصل لا يستطيع اختيار نفسه أبداً (resolveMapAction).
  _feedAbsentCaptain() {
    const captain = this.player(this.captainId);
    if (!this._isAbsent(captain)) throw new Error('القبطان متصل');
    const { hexId, card } = this.pending;
    this.usedMapActions.add(hexId);
    captain.alive = false;
    captain.eliminated = 'kraken';
    this.pending = null;
    this._onEliminated(captain);
    this._log(`القبطان المنقطع ${captain.name} أُلقي للكراكن!`, false, `القبطان ${captain.name} أُلقي للكراكن!`);
    // [ص1] لا فوز للطائفة هنا ولو كان القبطان هو قائدها: الاستبعاد سببه الانقطاع لا قرار لاعب،
    // وإلا فاز القائد بمجرد الخروج. قاعدة الفوز العادية في resolveMapAction لم تتغير.
    // ولا يُذكر شيء مختلف في السجل أو الإشعار كي لا يُكشف دوره.
    // ورقة Drunk تنقل القبطانية بنفسها مرة واحدة. وMermaid/Telescope تحتاجان قبطاناً يختار الآن.
    // في بقية الأوراق تُحسم الخلافة في نهاية الجولة بنفس ترتيب Drunk (قاعدة الخلافة الوحيدة في الكتيب).
    if ([C.NAV_ACTIONS.MERMAID, C.NAV_ACTIONS.TELESCOPE].includes(card.action)) this._applyDrunk('خلافة القبطان:');
    const result = { public: { type: 'kraken', target: captain.name, message: `🐙 أُلقي القبطان المنقطع ${captain.name} للكراكن!`, screen: `🐙 أُلقي القبطان ${captain.name} للكراكن!` } };
    return { ...result, ...this._executeCardAction(card) };
  }

  // ============ أدوات الراوي (Narrator Overrides) ============

  // أوراق الملاحة التي ما زالت في الأيدي تذهب إلى الـ Deep Sea مرة واحدة [ف7].
  // كل خطوة ملاحة تفرّغ يدها عند الاختيار، فالمتبقي هنا هو ما لم يُحسم فقط.
  _returnHands() {
    if (!this.nav) return;
    for (const hand of [this.nav.captainCards, this.nav.ltCards, this.nav.logbook]) {
      this.discardPile.push(...hand.splice(0));
    }
  }

  // إغلاق كل ما هو معلّق من الجولة الحالية (أسئلة، عروض، مراسم، تصويت)
  _closeOpenDecisions() {
    this.pausedForCharacters = null;
    this.afterAppointWindow = false;
    this.archivistOffer = null;
    this.pending = null;
    this.mutiny = null;
  }

  _assertRoundRunning() {
    if ([PHASES.LOBBY, PHASES.GATHERING, PHASES.GAME_OVER].includes(this.phase)) throw new Error('لا توجد جولة جارية');
  }

  // [ف6] لا يُستبعد لاعب عليه دور أو قرار معلّق حتى ينتقل أو ينتهي
  _assertRemovable(p) {
    if (this.phase === PHASES.LOBBY || this.phase === PHASES.GAME_OVER || !p.alive) return;
    const voting = [PHASES.LOYALTY_COMMIT, PHASES.POST_REVEAL, PHASES.MUTINY_TIE].includes(this.phase);
    const busy = voting ||
      [this.captainId, this.lieutenantId, this.navigatorId].includes(p.id) ||
      this.pausedForCharacters?.decisions[p.id] === 'pending' ||
      this.lookoutPending?.playerId === p.id ||
      this.archivistOffer?.targetId === p.id ||
      this.pending?.targetId === p.id ||
      (this.phase === PHASES.CULT_RITUAL && p.faction === C.FACTIONS.CULT_LEADER);
    // [R4] آخر من يصلح ليكون هدفاً أو ملاح طوارئ أو خليفة لقبطان مستبعد
    const rest = this.alivePlayers.filter(q => q.id !== p.id && q.id !== this.captainId);
    const needsTarget = this.phase === PHASES.MAP_ACTION || (this.phase === PHASES.CARD_ACTION && this.pending && !this.pending.targetId);
    if ((needsTarget && !rest.length) ||
        (this.pending?.type === 'emergency_navigator' && !rest.some(q => q.id !== this.lieutenantId)) ||
        (!this.player(this.captainId)?.alive && !rest.some(q => !q.tongueCut))) {
      throw new Error('هذا آخر لاعب مناسب للقرار الحالي - انتظر انتهاءه أولاً');
    }
    if (busy) throw new Error('هذا اللاعب عليه دور أو قرار معلّق - انقله أو انتظر انتهاءه أولاً');
  }

  _narratorSetCaptain(playerId) {
    const p = this.player(playerId);
    if (!p || !p.alive || p.tongueCut) throw new Error('هذا اللاعب لا يصلح قبطاناً');
    if (p.id === this.captainId) return;
    if (this.mutiny) throw new Error('انتظر انتهاء التصويت أولاً');
    if ([this.lieutenantId, this.navigatorId].includes(p.id)) throw new Error('هذا اللاعب يشغل منصباً آخر الآن');
    this._endOfferTo(this.captainId); // عرض الأرشيفي كان لأوراق القبطان السابق
    this.captainId = p.id;
  }

  // [E4] تغيير المرحلة مسموح فقط إذا كانت بيانات المرحلة المطلوبة موجودة فعلاً
  _narratorSetPhase(phase) {
    if (!Object.values(PHASES).includes(phase)) throw new Error('مرحلة غير معروفة');
    if (phase === this.phase) return;
    const refuse = () => { throw new Error('لا يمكن الانتقال إلى هذه المرحلة الآن'); };
    if ([PHASES.LOBBY, PHASES.GATHERING, PHASES.GAME_OVER].includes(this.phase)) refuse();
    switch (phase) {
      case PHASES.APPOINT: // بداية نظيفة للجولة مع نفس القبطان
        this._returnHands();
        this._closeOpenDecisions();
        this.nav = null;
        this.lieutenantId = null;
        this.navigatorId = null;
        this.isEmergencyNav = false;
        this.nextMutinyMods = this._freshMutinyMods();
        if (!this.player(this.captainId)?.alive) this._applyDrunk('خلافة القبطان:');
        this.phase = PHASES.APPOINT;
        this._checkPauseForCharacters('before_appoint');
        return;
      case PHASES.LOYALTY_COMMIT:
        if (!this.mutiny || this.mutiny.tieQueue) refuse();
        if (this.pausedForCharacters) throw new Error('بانتظار قرار بطاقة');
        // ما أضافه المحرّك الخفي صار في القبضات: لا رجوع للتصويت بعده، والمتاح الحسم أو الإلغاء
        if (this.mutiny.forced.size) throw new Error('لا رجوع للتصويت بعد بطاقة المحرّك الخفي - احسم التمرّد أو ألغه');
        this.mutiny.revealed = false;
        break;
      case PHASES.POST_REVEAL: // كشف مبكر: من لم يصوّت لا يُحسب له شيء. وسؤال مفتوح لا يُكشف فوقه
        if (!this.voteOpen || this.mutiny.tieQueue) refuse();
        if (this.pausedForCharacters) throw new Error('بانتظار قرار بطاقة');
        this._reveal();
        return;
      default: // بقية المراحل تُبنى بياناتها عند الوصول إليها باللعب
        refuse();
    }
    this.phase = phase;
  }

  // [قرار 16] المسدسات تنتقل بين اللاعب والاحتياطي فقط: إما كلها أو لا شيء
  _narratorSetGuns(playerId, guns) {
    const p = this.player(playerId);
    if (!p) throw new Error('لاعب غير معروف');
    if (this.phase === PHASES.LOBBY) throw new Error('المسدسات تُوزَّع عند بدء اللعبة');
    if (this.voteOpen) throw new Error('لا تعديل على المسدسات أثناء التصويت - انتظر حسم النتيجة');
    if (!Number.isInteger(guns) || guns < 0) throw new Error('عدد مسدسات غير صالح');
    const oldGuns = p.guns, taken = guns - oldGuns;
    if (taken > this.generalSupply) throw new Error(`الاحتياطي لا يكفي (المتوفر: ${this.generalSupply})`);
    p.guns = guns;
    this.generalSupply -= taken;
    console.log(`[GUNS] Narrator set ${p.name} guns: ${oldGuns} -> ${p.guns}`);
    this._log(`[سلاح] أمر الراوي: ضبط مسدسات ${p.name} من ${oldGuns} إلى ${p.guns}`);
  }

  // [N304] كل أداة تفحص قيمها قبل أي تغيير
  _narratorTarget(playerId, alive) {
    const p = this.player(playerId);
    if (!p) throw new Error('لاعب غير معروف');
    if (alive !== undefined && p.alive !== alive) throw new Error(alive ? 'هذا اللاعب خارج السفينة' : 'هذا اللاعب ما زال على السفينة');
    return p;
  }

  narratorOverride(action, payload = {}) {
    if (this.phase === PHASES.GAME_OVER) throw new Error('انتهت اللعبة');
    // قبل توزيع الأدوار لا شيء يُصحَّح: تعديل هنا يبقى ويخرّب التوزيع
    if (this.phase === PHASES.LOBBY && !['reorder_seats', 'end_game'].includes(action)) throw new Error('هذه الأداة تعمل بعد بدء اللعبة');
    switch (action) {
      case 'set_phase': this._narratorSetPhase(payload.phase); break;
      case 'set_guns': this._narratorSetGuns(payload.playerId, payload.guns); break;
      case 'set_captain': this._narratorSetCaptain(payload.playerId); break;
      case 'move_ship': this._applyLegalShipMove(payload.hexId); break;
      case 'eliminate': {
        const p = this._narratorTarget(payload.playerId, true);
        this._assertRemovable(p);
        p.alive = false;
        p.eliminated = ['kraken', 'overboard'].includes(payload.reason) ? payload.reason : 'narrator';
        this._onEliminated(p);
        break;
      }
      case 'revive': { const p = this._narratorTarget(payload.playerId, false); p.alive = true; p.eliminated = null; break; }
      case 'set_off_duty': {
        const p = this._narratorTarget(payload.playerId, true);
        if (typeof payload.value !== 'boolean') throw new Error('قيمة غير صالحة');
        p.offDuty = payload.value;
        break;
      }
      case 'end_game': {
        if (!Object.values(VICTORY).includes(payload.victory)) throw new Error('اختر الفريق الفائز');
        this._endGame(payload.victory, typeof payload.reason === 'string' && payload.reason ? payload.reason.slice(0, 120) : 'قرار الراوي');
        break;
      }
      case 'force_finish_round': this._assertRoundRunning(); this._finishRound(); break;
      case 'cancel_lookout': this._closePeek(); break; // [إصلاح #7] إلغاء معاينة عالقة
      case 'reorder_seats': {
        const order = Array.isArray(payload.order) ? payload.order : [];
        if (order.length !== this.players.length || new Set(order).size !== order.length || !order.every((id) => this.player(id))) {
          throw new Error('الترتيب يجب أن يشمل كل اللاعبين مرة واحدة');
        }
        order.forEach((pid, i) => { this.player(pid).seat = i; });
        this.players.sort((a, b) => a.seat - b.seat);
        break;
      }
      default: throw new Error('أمر راوٍ غير معروف');
    }
    this._refreshConsultantPick();
    this._log(`[راوي] ${action}`, true);
  }

  // ============ العروض (Views) ============

  // ما يراه الجميع
  publicState() {
    const shown = this.mutiny?.shown; // [قرار 15] أثناء التصويت: الأرصدة كما كانت عند بدايته
    return {
      code: this.code,
      mode: this.mode,
      phase: this.phase,
      round: this.round,
      readyPlayerIds: Array.from(this.readyPlayers),
      hasNarrator: !!this.narratorId,
      shipHex: this.shipHex,
      lastPlayedCard: this.lastPlayedCard,
      lastActivatedCharacter: this.lastActivatedCharacter,
      // [قاعدة الحركة] المصدر الوحيد للحقيقة للأسهم في الراسم: نفس خريطة السيرفر.
      hexes: serializeMap(this.map),
      usedMapActions: [...this.usedMapActions],
      captainId: this.captainId,
      lieutenantId: this.lieutenantId,
      navigatorId: this.navigatorId,
      generalSupply: shown ? shown.supply : this.generalSupply,
      drawPileCount: this.drawPile.length,
      discardPileCount: this.discardPile.length,
      cultRitualsLeft: this.cultRitualDeck.length,
      supplyLineCrossed: this.supplyLineCrossed,
      pendingType: this.pending?.type || null,
      pendingAction: this.pending?.action || this.pending?.ritual || null,
      pendingStage: this.pending?.stage || null, // [N410] التلسكوب: يُختار من ينظر، أو ينظر من اختير. بلا اسمه
      // [F08/C14] معاينة المراقب المعلقة: Boolean فقط للعموم (لا تسريب هوية المفعّل للجمهور/الشاشات)
      // الحامل يرى العلم الخاص به عبر privateState.yourLookoutPending (أنزل)
      // [C02] إعلام القبطان بأن المستعار عيّن الـ Lieutenant مسبقاً (قفل الاختيار)
      consultantLtPick: this.nextMutinyMods.consultantLtPick,
      // [قرار 14] يكفي الجميع أن اللعبة تنتظر قرار بطاقة. صاحبها يعرف من privateState، والراوي من narratorState
      pausedForCharacters: this.pausedForCharacters ? { waiting: true } : null,
      mutinyRevealed: this.mutiny?.revealed
        ? Object.fromEntries(this.mutiny.commitments)
        : null,
      doubledIds: this.mutiny?.revealed ? [...this.mutiny.doubled] : [],
      smugglerIds: [...this.smugglerIds], // معلن وقت تفعيل البطاقة
      voteNo: this.mutiny?.no ?? null,
      voteOpen: this.voteOpen,
      mutinyThreshold: this.mutinyThreshold(),
      mutinyCap: this.nextMutinyMods.equalizer ? 1 : null,
      lastMutiny: this.lastMutiny || null,
      mutinyCommittedIds: this.mutiny
        ? Array.from(this.mutiny.commitments.keys())
        : null,
      mutinyResolveDelayLeft: (this.phase === PHASES.POST_REVEAL && this.mutiny?.revealedAt)
        ? Math.max(0, Math.ceil((RESOLVE_DELAY_MS - (Date.now() - this.mutiny.revealedAt)) / 1000))
        : 0,
      mutinyCommitDelayLeft: (this.phase === PHASES.LOYALTY_COMMIT && this.mutiny?.startedAt)
        ? Math.max(0, Math.ceil((MUTINY_COMMIT_DELAY_MS - (Date.now() - this.mutiny.startedAt)) / 1000))
        : 0,
      mutinyTieQueue: this.mutiny?.tieQueue || null,
      mutinyTieChooser: this.mutiny?.tieChooser || null,
      winner: this.winner,
      winReason: this.winReason,
      players: this.players.map(p => ({
        id: p.id, name: p.name, seat: p.seat, alive: p.alive, eliminated: p.eliminated,
        guns: shown ? shown.guns.get(p.id) : p.guns, // المسدسات معلومة عامة خارج المطيانة
        offDuty: p.offDuty, tongueCut: p.tongueCut,
        floggingResult: p.floggingResult,
        resumes: p.resumes,
        characterRevealed: p.character?.revealed ? p.character.id : null,
        connected: p.connected,
        // الفرق تُكشف فقط عند نهاية اللعبة
        faction: this.phase === PHASES.GAME_OVER ? p.faction : null,
      })),
      log: this.log.filter(l => !l.secret).slice(-50),
    };
  }

  // [ف31][ف37] شاشة العرض تُفتح بكود الغرفة وحده: لا شيء فيها يقول من المنقطع، لا علامة ولا سطر في السجل
  screenState() {
    const pub = this.publicState();
    return {
      ...pub,
      players: pub.players.map(({ connected, ...p }) => p),
      log: this.log.filter(l => !l.secret && l.screen !== '').slice(-50).map(({ t, msg, screen = msg }) => ({ t, msg: screen, secret: false })),
    };
  }

  // [N404] للراوي وحده: من تنتظره اللعبة الآن. فارغ = الراوي نفسه، أو لا أحد
  _waitingFor() {
    const cap = [this.captainId], { pending } = this;
    if (this.pausedForCharacters) return this._awaitedHolders().map(p => p.id);
    if (this.archivistOffer) return [this.archivistOffer.targetId];
    // معاينة مفتوحة توقف كل خطوة تسحب أوراقاً، والقبطان يُرفض إلى أن يقرر صاحبها
    const draws = this.phase === PHASES.POST_REVEAL || pending?.type === 'emergency_navigator' || pending?.stage === 'pick_player' ||
      (this.phase === PHASES.APPOINT && !this._hasOtherAlive());
    if (this.lookoutPending && draws) return [this.lookoutPending.playerId];
    switch (this.phase) {
      case PHASES.GATHERING: return this.narratorId ? [] : this.players.filter(p => !this.readyPlayers.has(p.id)).map(p => p.id);
      case PHASES.LOYALTY_COMMIT: {
        const late = this.alivePlayers.filter(p => p.id !== this.captainId && !this.mutiny?.commitments.has(p.id));
        return late.length ? late.map(p => p.id) : cap;
      }
      case PHASES.MUTINY_TIE: return this.mutiny?.tieChooser ? [this.mutiny.tieChooser] : cap;
      case PHASES.NAV_LIEUTENANT: return [this.lieutenantId];
      case PHASES.NAV_NAVIGATOR: return [this.navigatorId];
      case PHASES.CARD_ACTION: return pending?.stage === 'decide' ? [pending.targetId] : cap;
      case PHASES.CULT_RITUAL: return this.players.filter(p => p.faction === C.FACTIONS.CULT_LEADER).map(p => p.id);
      case PHASES.LOBBY: case PHASES.GAME_OVER: return [];
      default: return cap;
    }
  }

  _ownVote(pid) {
    const n = this.mutiny.commitments.get(pid);
    return n === undefined ? null : n - (this.mutiny.forced.get(pid) || 0);
  }

  // ما يراه لاعب معين فقط
  privateState(playerId) {
    const p = this.player(playerId);
    if (!p) return null;
    const priv = {
      yourId: p.id,
      faction: p.faction,
      character: p.character ? { id: p.character.id, revealed: p.character.revealed, ...CHARACTER_BY_ID[p.character.id] } : null,
      guns: p.guns,
      vote: this.mutiny && p.alive && p.id !== this.captainId ? { ...this._voteLimits(p), mine: this._ownVote(p.id) } : null,
      // [C14] الحامل وحده يعرف أن لديه قرار المراقب معلّقاً (لا تُبث الهوية للجمهور)
      yourLookoutPending: !!this.lookoutPending && this.lookoutPending.playerId === playerId,
      yourLookoutQueued: this.pending?.lookoutQueue === playerId,
      yourArchivistPending: !!this.archivistOffer && this.archivistOffer.targetId === playerId,
      archivistOfferedBy: (this.archivistOffer && this.archivistOffer.targetId === playerId) ? this.player(this.archivistOffer.offeredById)?.name : null,
      yourConsultantRepick: this._consultantMustRepick(playerId),
      yourCardNow: this._cardNow(p),
      yourQuestion: this._isAskedNow(playerId) ? this.pausedForCharacters.numbers[playerId] : null,
      // [C2] من حالة الخادم لا من ذاكرة الصفحة: ينجو من تحديث الصفحة ويختفي بانتهاء القرار
      yourTelescopePending: this.pending?.action === 'telescope' && this.pending.stage === 'decide' && this.pending.targetId === playerId,
      yourCharacterPausePending: !!(this.pausedForCharacters && this.pausedForCharacters.decisions[playerId] === 'pending'),
    };

    // [C02] Persistent Cultist State hydration
    if (p.faction === C.FACTIONS.CULTIST && p.knownCultLeader) {
      priv.knownCultLeader = p.knownCultLeader;
    }
    if (p.faction === C.FACTIONS.CULT_LEADER && this.pending?.type === 'cult_ritual') priv.yourSkipAllowed = this._maySkipRitual();
    if (p.faction === C.FACTIONS.CULT_LEADER && this.pending?.ritual === C.CULT_RITUALS.CONVERSION) {
      priv.convertTargets = this.convertiblePlayers().map(q => q.id); // [E12]
    }
    if (p.faction === C.FACTIONS.CULT_LEADER && p.knownCultists) {
      priv.knownCultists = p.knownCultists;
    }

    // القراصنة يعرفون بعضهم (من التجمع السري)
    // [إصلاح #17] اللقطة المثبتة وقت التجمع، مع احتياط للحالة قبل التجمع
    if (p.originalFaction === C.FACTIONS.PIRATE) {
      priv.knownPirates = p.pirateCohort || this.players
        .filter(q => q.originalFaction === C.FACTIONS.PIRATE)
        .map(q => ({ id: q.id, name: q.name }));
    }
    // أوراق الملاحة في يد اللاعب حسب مرحلته أو عرض الأرشيفي المعلق
    const isTargetOfArchivist = this.archivistOffer && this.archivistOffer.targetId === playerId;
    if ((this.phase === PHASES.NAV_CAPTAIN && playerId === this.captainId) || (isTargetOfArchivist && playerId === this.captainId)) {
      priv.navCards = this.nav.captainCards;
    }
    if ((this.phase === PHASES.NAV_LIEUTENANT && playerId === this.lieutenantId) || (isTargetOfArchivist && playerId === this.lieutenantId)) {
      priv.navCards = this.nav.ltCards;
    }
    if (this.phase === PHASES.NAV_NAVIGATOR && playerId === this.navigatorId) {
      priv.navCards = this.nav.logbook;
    }
    return priv;
  }

  // الراوي يرى كل شيء
  narratorState() {
    return {
      ...this.publicState(),
      waitingFor: this._waitingFor(),
      lookoutPending: !!this.lookoutPending,
      generalSupply: this.generalSupply,
      pausedForCharacters: this.pausedForCharacters ? { waiting: true, timing: this.pausedForCharacters.timing, pendingPlayers: this._awaitedHolders() } : null,
      fullPlayers: this.players.map(p => ({
        id: p.id, name: p.name, faction: p.faction, originalFaction: p.originalFaction,
        guns: p.guns, alive: p.alive, examined: p.examined,
        character: p.character,
      })),
      // [F10] حدود الثقة: لا نُرجع ترتيب drawPile الخام لمنع شمّ الكومة (قواعد ص12:
      // "لا يُكشف ما في الكومة عند الخلط"). العدّ الكافي معرَّض في publicState.drawPileCount.
      drawPileCount: this.drawPile.length,
      discardPile: this.discardPile,
      cultRitualDeck: this.cultRitualDeck,
      mutinyCommitments: this.mutiny ? Object.fromEntries(this.mutiny.commitments) : null,
      navState: this.nav,
      pending: this.pending,
      fullLog: this.log,
    };
  }

  _assertPhase(phase) {
    if (this.phase !== phase) throw new Error('هذا الإجراء غير متاح الآن'); // [N302]
  }
}

module.exports = { GameRoom, PHASES };
