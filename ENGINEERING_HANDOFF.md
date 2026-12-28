# ENGINEERING HANDOFF: Feed the Kraken (online)

Audience: a fresh AI/engineering session continuing this work. Read sections 0–3 first.

## 0. Status and hard constraints

| Item | State |
|---|---|
| Repo / branch / audited commit | `ahmedbasamadz/FeedTheKraken`, `claude/magical-wright-7n6i4b`, `8fc38c9` (identical to `main` at audit time) |
| Audit (Phase 1, read-only) | **Complete**, except files listed in section 2 |
| Fixes implemented | **None.** No application or test file has been changed |
| Anything executed | **Nothing.** App, tests and `npm install` were never run; `node_modules` is absent |
| Repair plan (section 9) | **Proposed, NOT approved.** The owner rejected starting it |
| Next input expected | The owner's **revised comprehensive testing strategy and specialized agent assignments** |

Constraints set by the owner:
- Do not implement repairs until explicitly approved. The last instruction was to stay in Plan Mode and wait.
- Do not invent game rules; ask when ambiguous. Preserve all working functionality. No rewrite without strong architectural evidence.
- Do not read or expose secrets. No PR, deploy or dependency change unless asked.
- The owner is **not a programmer**: report in simple Saudi Arabic. Separate static findings from verified runtime behaviour.

### Evidence labels
- **[CONFIRMED]**: provable from the source text. It does *not* mean reproduced at runtime.
- **[HYPOTHESIS]**: plausible, not proven.
- **[OWNER]**: stated or decided by the owner.
- **[PENDING]**: needs an owner decision. Do not finalize.

Reviewer tags: **R1** architecture, **R2** game logic, **R3** sync/client, **R4** tests, **L** lead auditor (read directly). Untagged IDs map to the Arabic report in the appendix (أ=A, ب=B, ج=C, د=D). E and F are extra items recorded only in this handoff.

Path shorthand: **GR** = `server/game/GameRoom.js`, **IDX** = `server/index.js`, **PL** = `public/player.html`. Line numbers are for commit `8fc38c9`.

## 1. Architecture in brief

- Node + Express 4.22.2 + Socket.io 4.8.3 (lockfile). Plain HTML/JS clients, no build step, no database, no CI.
- `npm start` runs `server/index.js` on port 3000 (`PORT` overrides), serving `public/` plus `/health` and `/api/stats`.
- Flow: client emit → `safe()` (IDX:87) → `GameRoom` method → `broadcast()` (IDX:38) sends `publicState` to everyone, plus `privateState` as `you` for each player and `narratorState` for the narrator. On error there is **no broadcast**, only an ack `{ok:false,error}`.
- The server is authoritative. State lives in memory only (`rooms` Map, IDX:19); a restart loses every game.

| File | Responsibility |
|---|---|
| `server/game/GameRoom.js` | State machine, all rules, views |
| `server/game/characters.js` | 22 cards with `timing` |
| `server/game/constants.js` | Decks, thresholds, off-duty roles, 40 guns |
| `server/game/mapLong.js` | 31-hex topology, exits, actions |
| `public/player.html` + `player.css` | Player UI |
| `public/narrator.html`, `public/display.html` | Narrator tools; shared screen |
| `public/ftk-map.js` | Canvas map renderer |
| `RULS & Character/*.md` | Rulebook and card texts (**source of truth for rules**) |

Phases (GR:16): lobby → pirate_gathering → appoint_team → loyalty_commit → post_reveal → (mutiny_tie) → nav_captain → nav_lieutenant → nav_navigator → (map_action) → (card_action / cult_ritual) → `_finishRound` → appoint_team; or game_over.

Ability pause: `_checkPauseForCharacters(timing)` GR:1539; `skipCharacterDecision` 1577; `_checkPauseResolution` 1589; `_onCharacterActivated` 1607. Call sites: `finishGathering` 241, `appointTeam` 350, `revealMutiny` 391, `_finishMutiny` 511, `_startNavigation` 554, `captainChoose` 638, `_finishRound` 1121, `triggerStartNavigation` 1615. Timing validation is in `activateCharacter` GR:1152–1171.

Round modifiers: `nextMutinyMods` GR:100 (excluded, mustReveal, equalizer, smugglerTarget, consultantLtPick). It resets after a successful mutiny (508, keeping smugglerTarget) and at round end (1115).

Verified as consistent: server and client map tables (31 nodes, `EXIT_TABLE`, 10 actions, victory cells 22/26/29 pirate, 25/28/30 sailor, 31 cult). Gun commitments are hidden before the reveal.

## 2. Inspection coverage

- **Read in full:** GR, IDX, `characters.js`, `constants.js`, `mapLong.js`, PL script, card texts, `PROJECT_MAP.md`, `package.json`, `.claude/launch.json`, all 9 files in `test/`.
- **Read by reviewers:** scripts of `narrator.html` and `display.html`, `ftk-map.js` (minus embedded base64), `README.md`, `PRODUCT.md`, the full rulebook.
- **Partial:** `index.html`, `player.css`, `prototype/index.html`, `DESIGN.md`, `.bak` files, `package-lock.json`.
- **Not read:** `storm.js`, `icons.js`, `site.css`, `sea-stage.css`, `display.css`, `narrator.css`, `public/vendor/*`, binary images (R1 viewed `map.jpg`).
- There is no `CLAUDE.md`, `AGENTS.md`, project skill or agent file.

## 3. The two reported issues

**Issue A [OWNER]:** a card meant to let the vote pass with one gun; the player could still submit two and lost both without the benefit. The owner's answers: the card was **Equalizer (المُعادِل)**, the **mutiny succeeded**, and both guns were lost.

**Issue B [OWNER]:** some moment-specific abilities sometimes do not appear for the eligible player. The owner has not yet named the abilities.

### 3.1 Issue A: confirmed defects

| ID | Finding [CONFIRMED] | Where | Source |
|---|---|---|---|
| A0 | *Not a bug:* the server rejects >1 gun under Equalizer and sets the threshold to 1. The cap exists in every commit in history | GR:369, 416 | L, R2, R3 |
| A1 | The client never learns of `equalizer`, `halved`, `excluded`, `mustReveal` or `peacemakerTarget`. It hard-codes 3/4/5 and offers all guns | GR:1661–1775; PL:342, 1187, 1357 | L, R2, R3 |
| A2 | The result modal decides success with the hard-coded threshold, before after-reveal cards resolve. Equalizer with 1 gun shows "failed", then the server applies success | PL:1585–1611; GR:416 | L, R2, R3 |
| A3 | `commitPool()` resets the pick to 0 before the ack. After a rejection the UI still shows 2, and the next tap submits **0**. The error shows for 4 s in `#err`, away from the dock | PL:1373, 409 | L, R3 |
| A4 | Instigator bypasses the Equalizer cap | GR:1481–1485 | L, R2, R3, R4 |
| A5 | Instigator sets `target.guns = 0` at once. On a **failed** mutiny nothing is refunded, and the guns do not reach `generalSupply` either. Peacemaker or Strategist protection on success also fails to restore them. Violates rulebook line 274 | GR:1485, 423–427, 485–492 | L, R2, R3, R4 |
| A6 | Wrong announcement text: Equalizer "settles ties for the mutiny"; Strategist "extra gun" | GR:1304, 1251 | L, R2, R3 |
| A7 | `commitGuns` has no "already committed" guard and no integer check. `undefined` gives a NaN total, strings can concatenate | GR:355–375, 406 | L, R1, R3, R4 |
| A8 | If every revealer has a cut tongue, guns are lost but the captain stays (rules silent) | GR:444–447 | L, R2 |
| A9 | Minstrel-excluded players see the full picker and must submit 0 themselves; Agitator targets get no hint | PL:1185; GR:365–368 | L, R3 |

Thresholds: 5–7 players 3, 8–9 players 4, 10–11 players 5. Rabble-rouser gives 2 / 2 / 3. Only Equalizer gives 1.

### 3.2 Issue A: root cause is NOT established

Literally submitting two guns with Equalizer active and losing both could not be found on any normal path.

- **[HYPOTHESIS, medium]** Equalizer never activated. Its owner was skipped (B3/B4), the first commit closed `afterAppointWindow` (GR:374), and the mutiny succeeded at the normal threshold. This would link issues A and B.
- **[HYPOTHESIS, medium]** Instigator forced the player's remaining guns in (A4). This is the only path found that takes more than one gun while Equalizer is active.
- **[HYPOTHESIS, high as confusion only]** Misleading UI (A1–A3, A6). It does not by itself explain losing two guns.
- **[HYPOTHESIS]** The deployed build differs from this repo.

**Reproduce at runtime before claiming a fix.**

### 3.3 Issue B: confirmed defects

| ID | Finding [CONFIRMED] | Where | Source |
|---|---|---|---|
| B1 | **Smuggler** is prompted after a failed mutiny while the phase is still `post_reveal`, but activation accepts only appoint/loyalty, so it always throws. Skip is the only way out. It works if used earlier, or in emergency navigation | GR:426, 1158, 1168, 1615 | L, R2, R3, R4 |
| B2 | **Spiritualist** window is unreachable. It opens only in `tryFinish` for yellow cards; all 6 yellow cards are Cult Uprising, which bypasses `tryFinish`. It is usable only unprompted during map_action/cult_ritual | GR:866–879, 917–919; `constants.js:60` | L, R2, R3, R4 |
| B3 | **Stale disconnect race:** the handler sets `connected=false` without checking `p.socketId === socket.id`. An old socket timing out after a rejoin marks an online player offline until the next rejoin | IDX:302–306; GR:1544 | L, R1–R4 |
| B4 | A player offline at the instant a window opens is skipped, and `player:rejoin` never re-offers | GR:1544; IDX:142 | L, R1, R2, R3 |
| B5 | A pending player who disconnects **freezes the game**. No timeout exists, and no narrator tool clears `pausedForCharacters` | GR:1539–1605, 1627 | L, R1–R4 |
| B6 | **Chief Cook** returns to appoint_team without a `before_appoint` check, so Consultant and Herbalist are not prompted. Others still pending keep an `after_appoint` prompt with no team; Debt Collector can be consumed with no effect | GR:1457–1474 | L, R2 |
| B7 | "Show identity to activate" never scrolls. On phones the identity card is below action, officers and crew, and hides again after 17 s. Team and mutiny modals cover the dock | PL:469, 552–557, 1040 | L, R3 |
| B8 | Wrong timing hints for Archivist, Smuggler and Spiritualist. After-appoint cards show "now" for the whole phase although the window closes at the first commit | PL:292–314 | L, R2, R3 |
| B9 | `renderIdentity` rebuilds without restoring selects, so the target can reset. Two-target cards default both lists to the same person | PL:774–805 (compare `paintPanel` 1379) | L, R3 |
| B10 | A stale pause (e.g. after `force_finish_round`) suppresses later windows. If its timing was `before_draw`, resolving it starts navigation with no team and locks | GR:1540, 1597 | L, R2 |
| B11 | "Anytime" cards and cards flipped back by Mentor get no prompt. Herbalist is prompted in round 1 with nothing to move | GR:1539 | R2 |

Runtime frequency of B3 is **[HYPOTHESIS]** (mechanism confirmed, never measured). It is the best candidate for "sometimes".

## 4. Other confirmed defects

| ID | Finding [CONFIRMED] | Where | Source |
|---|---|---|---|
| C1 | **Soft lock:** with fewer than 2 non-off-duty candidates both dropdowns hold the same (or no) option and `appoint()` returns early. The server's random fill is unreachable from the UI | PL:1154–1156, 1484–1486 | L |
| C2 | **Soft lock:** the Telescope decision exists only as a browser flag; rejoin does not restore it | PL:244, 418, 1089; IDX:151–166 | L, R1, R3 |
| C3 | 9–11 players + Drunk: off-duty goes to the *new* captain, not the one who navigated (rulebook 322) | GR:941, 1104 | L, R2 |
| C4 | Archivist targeting the captain during nav_lieutenant duplicates cards in the discard pile; `captainCards` is never cleared | GR:616, 651 | L, R2 |
| C5 | Gunsmith ignores committed guns and can create a gun | GR:1175, 1211, 489–492 | L, R4 |
| C6 | Random fill triggers too early because it excludes off-duty players (rulebook 330, 392); it also skips the loyalty vote | GR:291–303 | L, R2 |
| C7 | The narrator page has no reconnect handler | `narrator.html:309` | L, R1 |
| D1 | **Impersonation:** player IDs are public and `player:rejoin` needs only code + ID | IDX:142; GR:1715 | L, R1, R3 |
| D2 | **Narrator takeover:** `narrator:reclaim` needs only the code (rooms with a narrator) | IDX:120 | L, R1, R3 |
| D3 | Clients can send `narratorOverride` to bypass timing; anyone can call `cult:skip` | GR:1171, 1089 | L, R2, R3 |
| D4 | Acks return secrets: Mermaid/Telescope cards, the cult leader's ID, ritual team factions | IDX:91; GR:972, 985, 1024–1036 | L, R1, R3 |

### 4.1 Additional items (not in the Arabic report)

| ID | Finding | Status | Where | Source |
|---|---|---|---|---|
| E1 | `_emergencyReshuffle` **replaces** the draw pile, so leftover cards vanish (Smuggler with exactly 4 cards left, Archivist with 1 left) | CONFIRMED | GR:542, 614, 624 | L (found while writing this handoff) |
| E2 | A Cabin Search result can be overwritten by a following Cult Cabin Search (`{...result, ...after}`) | CONFIRMED | GR:851 | R1, R3 |
| E3 | `isNarrator` is never reset; after `display:join` to another room the socket keeps override rights there | CONFIRMED | IDX:85, 171 | R1 |
| E4 | Narrator `set_phase` to nav_captain with no navigation makes `privateState` throw and breaks broadcasts | CONFIRMED | GR:1629, 1766 | R1 |
| E5 | `character:instigator_response` is still live though `pendingInstigator` is never set: with Instigator revealed, any player can commit all their guns or flip the card back | CONFIRMED | IDX:289; GR:1506 | L |
| E6 | `cultDistributeGuns` accepts negative/non-integer values and ignores invalid targets | CONFIRMED | GR:1040 | L |
| E7 | Troublemaker/Peacemaker reveal the card before validating the target; a missing target leaves partial state | CONFIRMED | GR:1220–1237 | L |
| E8 | Look-Out holder eliminated mid-peek cannot decide and blocks progress; only the narrator's `cancel_lookout` helps | CONFIRMED | GR:1137, 398, 689 | R2 |
| E9 | Navigator jumps with 3 alive: no valid emergency navigator exists | CONFIRMED | GR:692 | R2 |
| E10 | Random fill plus a pending Archivist leaves a stale pause (see B10) | CONFIRMED | GR:554, 1617–1620 | L, R2, R4 |
| E11 | Look-Out decision is hidden while a pause is active; if cards are then drawn the peek is cancelled | CONFIRMED | PL:1034–1058; GR:1379 | R3 |
| E12 | Mermaid/Telescope target lists include the captain, whom the server rejects | CONFIRMED | PL:1277, 1281 | L |
| E13 | Secrets history is lost on refresh; a failed reconnect after a server restart is silent | CONFIRMED | PL:406, 436 | R3 |
| E14 | Rooms are never deleted; no room or rate limits | CONFIRMED | IDX:19 | R1 |
| E15 | A player who leaves a narrator-less lobby unready blocks auto-start | CONFIRMED | PL:1696; GR:261 | R1 |
| E16 | A saved session overrides a new `?code=` link | CONFIRMED | PL:391–403 | R1 |
| E17 | Ship position is not updated on a winning move | CONFIRMED | GR:765–782 | R1 |
| E18 | Pause names are public, hinting at who holds which card | CONFIRMED | GR:1691 | R3 |
| E19 | Activation overlay compares phone and server clocks (8 s) | CONFIRMED | PL:568 | R3 |
| E20 | A second tab shares `localStorage` and takes over the player's socket | CONFIRMED | PL:391; IDX:147 | R3 |

### 4.2 Suspected only

- **F1** A non-function ack or an unguarded disconnect broadcast may crash the server (IDX:87–96, 305). R1.
- **F2** A double tap may overwrite a valid commit with 0 (depends on latency; mechanism in A3/A7). R3.
- **F3** Actions tapped while offline may be sent before the rejoin and rejected. R3.
- **F4** Room codes may be guessable (~923k combinations, no rate limit); `cors: '*'` adds exposure. R1.
- **F5** `e2e.js` and `sim.js` may be flaky (pause errors not tolerated; random fill + Archivist). R4.
- **F6** Cell 13's yellow arrow to 20 is not visible in `map.jpg`. R1.

### 4.3 Stale docs and dead code

- README describes 3-player/quick modes and 13/23-cell maps; the code is Long-only, 31 cells, 5–11 players. `PROJECT_MAP.md` has stale constants.
- `map_f1.html`, cited as the map's source of truth, is not in the repo.
- **Do not restore `*.bak`:** they hold an older topology.
- `SUPPLY_LINE_AFTER_ROW` is unused; the live rule is the `BEFORE_SUPPLY_LINE` set (GR:14). Both delay constants are 0 (GR:11–12).

## 5. Card-by-card status

| Card | Server timing | Status |
|---|---|---|
| Captain, Kleptomaniac, Gunslinger, Minstrel, Agitator, Mentor | setup / anytime / after_appoint | Match card text |
| Gunsmith | anytime | Match; see C5 |
| Troublemaker, Peacemaker, Master Strategist | after_reveal | Match, except after Instigator (A5) |
| Rabble-rouser, Equalizer | after_reveal / after_appoint | Server correct; UI wrong (A1, A2) |
| Bosun | after_appoint | Effect matches; narrower window than card text [PENDING] |
| Herbalist, Consultant | before_appoint | Match; no prompt after Chief Cook (B6) |
| Look-Out | anytime | Match; soft-lock risk (E8) |
| Smuggler | before_draw | **Broken at its prompt** (B1) |
| Chief Cook | after_appoint | Effect matches; follow-up prompts missing (B6) |
| Archivist | before_draw (in navigation) | Self-target forbidden by code only [PENDING]; C4 |
| Spiritualist | yellow_turn | **No usable prompt** (B2) |
| Debt Collector | after_appoint | Match; partial payment is a documented interpretation |
| Instigator | after_reveal | Forced; differs from the card, but **[OWNER] keep forced** |

## 6. Owner decisions (confirmed)

1. Issue A's card is **Equalizer**; the mutiny **succeeded** and both guns were lost (owner's recollection, not reproduced).
2. **Instigator stays forced**, as it is now, even though the card says the player "may".
3. A **disconnected player's ability window waits a limited time, then is skipped**. The *exact duration* was not decided; 30 s was only an example.
4. Audit findings are kept. Repairs are **not** approved yet.

## 7. Pending decisions and unconfirmed assumptions

**Needed for Phase 1**
1. Equalizer + Instigator: does the 1-gun cap still apply? *Proposed default: yes*, from the card text "Each player may only reveal up to one gun". **Not confirmed.**
2. Wait duration for disconnected players. *Proposed default: 30 s.* **Not confirmed.**
3. May a player change a vote before the reveal? The server allows it, the UI does not. *Plan assumes one commit only.* **Not confirmed.**

**Helpful evidence**

4. Issue A: was the Equalizer announcement shown? Was Instigator used? How many players?
5. Issue B: which abilities, and had that phone just slept or reconnected?
6. Is the deployed build the same as this commit?

**Later phases**

7. Bosun: usable after a failed mutiny ("before navigation cards are drawn")?
8. Archivist: may the holder choose themselves?
9. Consultant's pick currently survives Chief Cook. Correct?
10. Smuggler's effect currently survives a successful mutiny and repeats in an emergency navigation. Correct?
11. All revealers tongue-cut (A8): what should happen?
12. Self-targeting: the UI excludes self for Troublemaker, Peacemaker and Smuggler; the card texts do not forbid it.

## 8. Tests: existing coverage and gaps

`npm test` runs only `test/sim.js`. **Nothing was executed; verdicts are from reading.**

| File | Needs server | Covers | Notes |
|---|---|---|---|
| `sim.js` | No | 210 random games, 5–11 players | Only "no throw, reaches game over". **Skips every card.** Unseeded |
| `four-problems-test.js` | No | Kleptomaniac, committed guns, clamping | Real assertions |
| `appoint-crash-test.js` | No | Minstrel, Agitator, Instigator, Spiritualist | Crash check; uses an impossible yellow Mermaid |
| `victory-validation-test.js` | No | Victory hexes | Two vacuous checks (lines 158, 168) |
| `ftk-map-test.js` | No | Topology, renderer, one 9-player game | Likely never exits: animation loop in `ftk-map.js:184` |
| `coords-check.js` | No | Prints coordinates | Not a test; always succeeds |
| `e2e.js` | Yes, :3000 | 8 players, full game | Auto-skips cards |
| `socket-3p-test.js` | Yes, `FTK_URL` | 7-player tie rotation | Misleading name |
| `player-ready-test.js` | Yes, :3000 | Narrator-less start | Stops at appoint_team |

**Gaps:** Equalizer, Rabble-rouser, Smuggler, a real Spiritualist window, disconnect during a pause, any rejoin, and gun conservation (= 40) have **no** meaningful assertion. 16 of 22 cards have no coverage: troublemaker, gunsmith, peacemaker, gunslinger, bosun, herbalist, lookout, master_strategist, smuggler, consultant, chief_cook, rabble_rouser, archivist, mentor, debt_collector, equalizer. **A green `npm test` says nothing about issues A or B.**

### Impact of fixes on existing tests

| Change | Impact |
|---|---|
| Stop zeroing guns in Instigator | Breaks `appoint-crash-test.js:81` (it locks in the bug) |
| Spiritualist window after rituals | Stalls `sim.js`, `e2e.js`, `ftk-map-test.js` until they handle `spiritualist_wait` |
| Restrict `cultSkipRitual` to the leader | Breaks `ftk-map-test.js:408`; `sim.js:123` fallback |
| Deduct guns at commit time (avoid) | Breaks `four-problems-test.js:67–108` |
| Smuggler fix, socketId check, integer validation | Expected safe |

### Recommended regression tests

**P0**
1. Equalizer: 2 guns rejected with no loss; 1 succeeds and costs 1; resets next round; combined with Instigator (after decision 7.1).
2. Rabble-rouser: 3→2, 4→2, 5→3, with losses checked on success and failure.
3. Instigator: failed mutiny refunds; success; with Peacemaker and Strategist.
4. Smuggler activated from its own prompt after a failed mutiny; the target draws 3.
5. Spiritualist with the real deck: use, skip, disconnect, dead cult leader, no rituals left.
6. Disconnect before and during each window; return before and after the limit; old socket closing after the new one rejoins.
7. Conservation after every step with random card activation and a logged seed: guns = 40 (players including eliminated, plus supply) and cards = 23.

**P1**
8. Commits blocked during after_appoint; two eligible cards at once; Chief Cook followed by Consultant/Herbalist.
9. Rejoin in every phase, including Telescope, Look-Out and Archivist.
10. Few-players appointment (C1, C6, E9). Off-duty after Drunk with 9–11 players (C3).
11. Full narrator-less game at phone size in a real browser: prompt visible, scrolls to the card, target preserved.

**P2**
12. One success and one wrong-timing test per remaining card; invalid payloads; ack contents contain no secrets.
13. Repair the vacuous checks and the `ftk-map-test.js` hang; add offline tests to `npm test`.

Suggested approach: write tests that **fail on `8fc38c9`** first (B1, B2 and A5 are deterministic), then fix.

## 9. Proposed three-phase repair plan (NOT APPROVED)

Each phase needs its own explicit approval. No new dependencies.

### Phase 1: Issues A and B

**`server/game/GameRoom.js`**
1. Add `_effectiveMutinyThreshold()`, used by `resolveMutinyOutcome` and `publicState`. Expose `mutinyThreshold` publicly and per-player min/max guns privately (Equalizer, Minstrel, Agitator). [A1, A2, A9]
2. `commitGuns`: integers only; reject a second commit *(assumes decision 7.3)*. [A7]
3. Instigator stays forced; remove `target.guns = 0` so guns leave only in `_finishMutiny`; respect the Equalizer cap *(assumes 7.1)*. [A4, A5]
4. Let Smuggler activate while its own `before_draw` decision is pending. [B1]
5. Add `_finishCardTurn()` that opens the Spiritualist window, replacing the `_finishRound()` calls in `_startCultRitual`, `cultDistributeGuns`, `cultConvert`, `cultAckCabinSearch` and `cultSkipRitual`. [B2]
6. Chief Cook triggers `before_appoint` after the current pause resolves. [B6]
7. Remove the `p.connected` filter (step 9's timer replaces it) and clear stale pause/window state on `force_finish_round`. [B4, B10]
8. Correct the Equalizer and Strategist announcement texts. [A6]

**`server/index.js`**

9. Ignore a disconnect when `p.socketId !== socket.id`. Add a limited wait *(duration per 7.2)* for a **disconnected** player with a pending decision, Spiritualist included, then call `skipCharacterDecision`/`skipSpiritualist`. A rejoin cancels it; connected players have no timer. [B3, B4, B5]

**`public/player.html`**

10. Use the server's threshold and limits. `commitPool` keeps the pick on rejection and blocks double taps; show errors via `toast`. [A1, A3, F2]
11. The reveal modal says the result may change until the captain resolves. [A2]
12. The identity button scrolls to the card and is added to the Spiritualist window; fix hints; preserve target selection (reuse the `paintPanel` approach); Smuggler's list shows only captain and lieutenant. [B7, B8, B9]

**`test/`**

13. Add `character-abilities-test.js` for the P0 tests and item 8; update `sim.js`, `e2e.js`, `ftk-map-test.js` and `appoint-crash-test.js`.

### Phase 2: freezes and rule deviations
C1–C7, with **C1 and C2 first** because they stop the game. Triage candidates to add, not yet proposed to the owner: E1, E8, E9, E10, E12.

### Phase 3: privacy and cheating
Per-player and narrator secret tokens (D1, D2); drop client `narratorOverride` and check the caller in `cultSkipRitual` (D3); minimal acks (D4). Triage candidates to add: E3–E6, F1, F4.

### Verification after Phase 1
`npm install`; `npm test`; the offline tests; then start the server and run `e2e.js`, `socket-3p-test.js`, `player-ready-test.js`. Finally play with 5 browser contexts at phone size: Equalizer, Smuggler, Spiritualist, and disconnect/reconnect, with screenshots.

## 10. Risks and dependencies

- Step 7 depends on step 9: removing the `connected` filter **without** the timer makes freezes worse.
- Step 5 must land together with the test updates, or test games stall.
- The wait can add up to its full duration per decision for a player who left for good.
- Longer or named pauses can hint at who holds a card (E18).
- Fixing D1/D2 changes the join/rejoin contract across the player, narrator and home pages and `localStorage`; active sessions would need to rejoin.
- `PL` relies on fixed element IDs (`chT`, `chT2`, `chR`, `ltSel`, `navSel`, …) and signature-based painting; keep both.

### Must be preserved
Rooms with and without a narrator; 5–11 players and faction setup; secret voting; rotating tie-break; navigation and denial of command; map and victory rules; supply line; cult rituals and conversion; Look-Out and Archivist restore after refresh; narrator tools; shared display; current visual design and motion; the server-side Equalizer cap.

## 11. Next steps for the new session

1. Read this file. **Do not repeat the audit.** Check `git log` for changes since `8fc38c9`; if there are any, re-verify the line numbers.
2. Obtain the owner's testing strategy and agent assignments, and map them to section 8.
3. Get decisions 7.1–7.3, and ask for evidence items 7.4–7.6.
4. Present the merged plan for approval. Implement only the phase that is approved.
5. Develop on `claude/magical-wright-7n6i4b`; open no PR unless asked.

---

# Appendix: owner-facing audit report (Arabic, as delivered)

# تقرير فحص لعبة «أطعِم الكراكن» + خطة الإصلاح

## السياق

وصلتنا مشكلتان من اللعب الفعلي: (أ) بطاقة تخلي التمرّد ينجح بمسدس واحد لكن اللاعب يحط اثنين ويخسرهم، (ب) قدرات ما تظهر لأصحابها في وقتها. المطلوب فحص قراءة فقط، ثم خطة إصلاح صغيرة تحافظ على كل شيء شغّال.

**مهم:** كل النتائج من **قراءة الكود فقط**. ما شغّلت اللعبة ولا الاختبارات، وما عدّلت أي ملف في المشروع. كلمة «مؤكد» تعني: مثبت من نص الكود. ولا تعني: شفته يصير قدامي.

---

## 1) الخلاصة

- **مشكلة القدرات (ب) لها أسباب مؤكدة:**
  - **المهرّب:** اللعبة تقول له «حان وقت بطاقتك»، ولما يضغط ترفضه. ما يقدر إلا يتخطى.
  - **الروحاني:** نافذته ما تفتح أبداً، بسبب ترتيب خاطئ في الكود.
  - **أي لاعب انقطع جواله ورجع:** السيرفر ممكن يظل يعتبره «منقطع» ويتجاوز قدراته. هذا أقوى تفسير لكلمة «أحياناً».
  - **على الجوال:** زر «اعرض الهوية للتفعيل» يفتح البطاقة تحت في الصفحة بدون ما ينزّلك لها، فيبان كأنه ما اشتغل.
- **مشكلة التصويت (أ):** السيرفر فيه حماية صحيحة: مع «المُعادِل» يرفض أي أحد يحط أكثر من مسدس. **لكن الشاشة ما تدري عن البطاقة أبداً:** تعرض كل المسدسات، وتكتب «العتبة 3»، وتعلن «فشل التمرّد» وهو ناجح.
  - **ما لقيت** طريقاً عادياً يخسر فيه اللاعب مسدسين حطهم بنفسه والمُعادِل شغّال. عندي تفسيران مرجّحان في القسم 7.
- **ما تحتاج إعادة كتابة.** الأساس سليم (السيرفر هو الحَكَم)، والإصلاحات صغيرة ومحددة.
- **فيه ثغرات خصوصية:** لاعب عنده خبرة تقنية يقدر يشوف أدوار غيره. تفاصيلها تحت.

---

## 2) تغطية الفحص

المستودع `ahmedbasamadz/FeedTheKraken`، الفرع `claude/magical-wright-7n6i4b`، النسخة `8fc38c9`. فيه 67 ملفاً. ما فيه `CLAUDE.md` ولا `AGENTS.md` ولا قاعدة بيانات.

| الحالة | الملفات |
|---|---|
| قُرئت كاملة | `GameRoom.js`، `index.js`، `characters.js`، `constants.js`، `mapLong.js`، كود `player.html`، بطاقات الشخصيات، `PROJECT_MAP.md`، `package.json`، كل ملفات `test/` |
| قرأها المراجعون المستقلون | كود `narrator.html` و`display.html`، `ftk-map.js` (بدون الصور المدمجة)، `README.md`، `PRODUCT.md`، كتيب القواعد كامل (أنا قرأت أغلبه) |
| قراءة جزئية | `index.html`، `player.css`، `prototype/index.html`، `DESIGN.md`، ملفات `.bak`، `package-lock.json` |
| ما قُرئت | `storm.js` (مشهد العاصفة، شكلي)، `icons.js`، `site.css`، `sea-stage.css`، `display.css`، `narrator.css`، مكتبات `vendor/`، والصور |

راجع الكود 4 مراجعين مستقلين (البنية، منطق اللعبة، التزامن، الاختبارات). وصل أكثر من واحد منهم لنفس الأسباب الرئيسية، وأنا تحققت منها في الكود. نقاط قليلة في 5-ج و5-د مصدرها مراجع واحد.

---

## 3) كيف تشتغل اللعبة

```
جوال اللاعب ──(ضغطة زر)──▶ السيرفر index.js ──▶ محرك اللعبة GameRoom.js
     ▲                                                │ يتحقق ويغيّر الحالة
     └────────(نسخة جديدة من الحالة لكل واحد)◀─────────┘
```

- **التقنية:** Node.js مع Express وSocket.io، والصفحات HTML عادية.
- **السيرفر هو الحَكَم:** الجوال يطلب فقط، والسيرفر يقبل أو يرفض. كل لاعب توصله الحالة العامة وأسراره هو، والراوي يشوف كل شيء.
- **ترتيب الجولة:** تعيين الفريق ← التصويت ← كشف المسدسات ← (تعادل) ← القبطان ← المساعد ← الملّاح ← حدث الخريطة ← حدث الورقة/المراسم ← جولة جديدة.
- **إيقاف القدرات:** في لحظات محددة المحرك يوقف اللعبة وينتظر أصحاب البطاقات (`_checkPauseForCharacters`، سطر 1539).
- **الحفظ:** كل شيء في ذاكرة السيرفر. لو أُعيد تشغيله تضيع كل الألعاب. واللاعب يرجع بمعرّف محفوظ في متصفحه.

---

## 4) أشياء شغّالة لازم نحافظ عليها

الغرف براوٍ وبدون راوٍ · من 5 إلى 11 لاعباً وتوزيع الفرق · سرية التصويت قبل الكشف · حسم التعادل بالدور · الملاحة ورفض الأوامر · الخريطة وشروط الفوز (مطابقة بين السيرفر والشاشة) · خط الإمداد · المراسم والتحويل · المراقب بعد تحديث الصفحة · أدوات الراوي وشاشة العرض · تصميم الواجهة وحركاتها · ومنع المُعادِل لأكثر من مسدس في السيرفر.

---

## 5) النتائج المؤكدة من الكود

(`GR` = ‏`server/game/GameRoom.js`، `IDX` = ‏`server/index.js`، `PL` = ‏`public/player.html`)

### مشكلة أ: التصويت

| # | النتيجة | المكان |
|---|---|---|
| أ1 | السيرفر ما يرسل للشاشة أن المُعادِل شغّال. الشاشة تحسب العتبة 3/4/5 ثابتة وتعرض كل المسدسات | GR `publicState` ‏1661 · PL ‏342، 1187، 1357 |
| أ2 | نافذة النتيجة تقول «فشل التمرّد» مع المُعادِل، ثم السيرفر يعتبره ناجحاً ويخصم | PL ‏1585–1606 مقابل GR ‏416 |
| أ3 | لو رفض السيرفر المسدسين، الضغطة الثانية ترسل **صفر** (ولاء) والشاشة لسا تعرض 2. ورسالة الخطأ تختفي بعد 4 ثوانٍ | PL `commitPool` ‏1373، `ack` ‏409 |
| أ4 | المحرّك الخفي يتخطى حد المُعادِل ويحط كل مسدسات اللاعب | GR ‏1484 |
| أ5 | المحرّك الخفي يصفّر المسدسات فوراً، ولو فشل التمرّد **ما ترجع أبداً**. القواعد تقول ترجع | GR ‏1485 و423–427 |
| أ6 | وصف المُعادِل المعروض للجميع خطأ («حسم التعادل لصالح التمرد»)، ووصف الاستراتيجي خطأ كذلك | GR ‏1304، 1251 |

### مشكلة ب: ظهور القدرات

| # | النتيجة | المكان |
|---|---|---|
| ب1 | **المهرّب:** بعد فشل التمرّد يُطلب منه القرار والمرحلة لسا «بعد الكشف»، والتفعيل مسموح فقط في التعيين أو التصويت، فيُرفض دائماً | GR ‏426، 1158، 1168، 1615 |
| ب2 | **الروحاني:** كل الأوراق الصفراء «نهوض الطائفة»، وهذا المسار ما يمر على نافذة الروحاني أبداً | GR ‏866–879، 917–919 · `constants.js:60` |
| ب3 | **انقطاع متأخر:** إذا رجع اللاعب باتصال جديد ثم انتهى القديم، يُسجَّل «منقطع» وهو متصل، وبعدها تُتجاوز قدراته حتى يعيد الاتصال | IDX ‏302–306 · GR ‏1544 |
| ب4 | لاعب منقطع لحظة فتح النافذة يُتجاوز فوراً، وما يُسأل بعد رجوعه | GR ‏1544 · IDX ‏142 |
| ب5 | لاعب انقطع **أثناء** انتظار قراره = اللعبة تتجمد للجميع، وما عند الراوي زر يفكّها | GR ‏1539–1605، 1627 |
| ب6 | بعد **كبير الطهاة** ما يُسأل المستشار ولا العشّاب مع أننا رجعنا للتعيين | GR ‏1457–1474 |
| ب7 | زر «اعرض الهوية» ما ينزّل الصفحة للبطاقة، والنوافذ المنبثقة تغطي الطلب | PL ‏469، 552–557، 1040 |
| ب8 | تلميح «وقت القدرة» خطأ للأرشيفي والمهرّب والروحاني | PL ‏303، 308، 310 |
| ب9 | قائمة اختيار الهدف ترجع لأول اسم إذا تحدّثت البطاقة | PL ‏774–778 |

### ج: أخطاء أخرى

| # | النتيجة | المكان |
|---|---|---|
| ج1 | **تجمّد:** إذا بقي أقل من لاعبَين متاحين، القائمتان تعطيان نفس الاسم (أو فاضيتين) وزر التعيين ما يشتغل | PL ‏1154–1156، 1486 |
| ج2 | **تجمّد:** قرار التلسكوب يضيع لو حدّث اللاعب الصفحة | PL ‏244، 418 · IDX ‏151–166 |
| ج3 | مع 9–11 لاعباً وورقة «سُكر»، الاستراحة تروح للقبطان الجديد بدل اللي أبحر فعلاً | GR ‏941، 1104 |
| ج4 | الأرشيفي على القبطان في دور المساعد يكرر أوراقاً في المجموعة | GR ‏616، 651 |
| ج5 | صانع الأسلحة ممكن يطلع مسدساً زيادة من العدم لو فعّلها بعد ما حط كل مسدساته | GR ‏1175، 1211 |
| ج6 | الملء العشوائي يبدأ أبكر من القواعد، لأنه يستثني اللي في استراحة | GR ‏291–303 |
| ج7 | صفحة الراوي ما ترجع تلقائياً بعد انقطاع الشبكة | `narrator.html:309` |

### د: خصوصية وغش (تحتاج خبرة تقنية)

| # | النتيجة | المكان |
|---|---|---|
| د1 | معرّفات اللاعبين ظاهرة للكل، والمعرّف مع كود الغرفة يكفي للدخول مكان أي لاعب ورؤية دوره | IDX ‏142 · GR ‏1715 |
| د2 | أي أحد معه كود غرفة فيها راوٍ يقدر يصير الراوي | IDX ‏120 |
| د3 | الجوال يقدر يطلب تجاوز فحص التوقيت، وأي لاعب يقدر يتخطى المراسم | GR ‏1171، 1089 |
| د4 | ردود السيرفر فيها أسرار زيادة، مثل هوية قائد الطائفة | IDX ‏91 |

---

## 6) مشتبه فيها (ما ثبتت)

- كم مرة يصير الانقطاع المتأخر (ب3) في اللعب الفعلي. الآلية موجودة، لكن التكرار غير مقاس.
- طلب مشوّه من لاعب ممكن يوقف السيرفر كله (IDX ‏91–94).
- الضغط مرتين بسرعة ممكن يبدّل التصويت إلى صفر (يعتمد على سرعة الشبكة).
- النسخة المنشورة عندك ممكن تختلف عن هذا الكود. حماية المُعادِل موجودة في كل النسخ المحفوظة هنا.

---

## 7) الأسباب المرجّحة ودرجة الثقة

**مشكلة أ** (حسب جوابك: المُعادِل، والتمرّد نجح، وخسر الاثنين):

| الفرضية | الثقة |
|---|---|
| الشاشة تعرض معلومات خطأ فتخلي اللاعب يحسب البطاقة ما اشتغلت (أ1–أ3، أ6) | عالية أنها تسبب ارتباكاً، لكنها **ما تفسّر لحالها** خسارة مسدسين |
| المُعادِل **ما تفعّل أصلاً**: تجاوزته اللعبة بسبب الانقطاع (ب3/ب4)، وأول تصويت قفل نافذته، فبقيت العتبة عادية ونجح التمرّد بمسدسات الجميع | متوسطة. وهذا يربط المشكلتين ببعض |
| المحرّك الخفي أجبر اللاعب على مسدساته كلها (أ4) | متوسطة. هو الطريق الوحيد اللي لقيته لخسارة أكثر من مسدس والمُعادِل شغّال |

**مشكلة ب:** المهرّب والروحاني: عالية جداً. الانقطاع: عالية للآلية، ومتوسطة للتكرار. زر الهوية على الجوال: عالية.

---

## 8) مخاطر الإصلاح

- **الاختبارات الحالية ما تكشف هالمشاكل:** `npm test` يلعب 210 ألعاب **ويتخطى كل البطاقات**. نجاحه ما يعني أن القدرات سليمة.
- إصلاح الروحاني يضيف وقفة جديدة، فلازم نحدّث `sim.js` و`e2e.js` و`ftk-map-test.js` وإلا تتعلق.
- إصلاح ضياع المسدسات يغيّر سطراً في `appoint-crash-test.js:81` يثبّت السلوك الخاطئ.
- وقت الانتظار للمنقطع يبطئ اللعبة 30 ثانية كحد أقصى لكل قرار إذا صاحبه غايب.

---

## 9) سيناريوهات الاختبار المقترحة

1. مُعادِل شغّال: مسدسان يُرفضان والعدد ما ينقص، مسدس واحد ينجح ويُخصم واحد، والجولة الجاية ترجع عادية.
2. مُعادِل + محرّك خفي · محرّك خفي + تمرّد فاشل ترجع فيه المسدسات · محرّك خفي + صانع السلام أو الاستراتيجي.
3. مثير الشغب: 3←2، 4←2، 5←3.
4. مهرّب يفعّل من نافذته بعد تمرّد فاشل، ويسحب المختار 3 أوراق.
5. روحاني مع ورقة صفراء حقيقية: تفعيل، تخطٍّ، انقطاع، وقائد طائفة ميت.
6. انقطاع قبل النافذة وأثناءها، ورجوع خلال 30 ثانية وبعدها، واتصال قديم ينتهي بعد الجديد.
7. كبير الطهاة ثم مستشار أو عشّاب.
8. مجموع المسدسات = 40 بعد كل خطوة، مع تفعيل بطاقات عشوائي.
9. لعبة كاملة بدون راوٍ على مقاس جوال.

---

## 10) خطة الإصلاح (أقل تغيير ممكن)

> **حالة هذه الخطة: مقترحة وغير معتمدة.** المالك طلب عدم التنفيذ وانتظار استراتيجية الاختبار المعدّلة. كل مرحلة تحتاج موافقة منفصلة. بلا مكتبات جديدة، وبلا نشر أو Pull Request إلا بطلبه.

### المرحلة 1: المشكلتان أ و ب

**`server/game/GameRoom.js`**
1. دالة واحدة `_effectiveMutinyThreshold()` تُستخدم في `resolveMutinyOutcome` و`publicState`. ويُضاف للحالة `mutinyThreshold`، ولكل لاعب حدّه الأدنى والأعلى (مُعادِل/منشد/محرّض).
2. `commitGuns`: رقم صحيح فقط، ورفض تصويت ثانٍ لنفس اللاعب.
3. المحرّك الخفي يبقى **إجبارياً** كما اخترت، مع حذف `target.guns = 0` (الخصم يصير فقط عند النجاح في `_finishMutiny`)، والالتزام بحد المُعادِل.
4. السماح للمهرّب بالتفعيل أثناء نافذته (`pausedForCharacters` من نوع `before_draw` وقراره معلّق).
5. مسار إنهاء واحد `_finishCardTurn()` يفتح نافذة الروحاني بعد المراسم، يستبدل نداءات `_finishRound()` في `_startCultRitual` ودوال `cult*`.
6. كبير الطهاة يستدعي `before_appoint` بعد انتهاء النافذة الحالية.
7. حذف شرط `p.connected` من `_checkPauseForCharacters` (المهلة في الخطوة 9 تحل محله)، وتنظيف الوقفة العالقة عند `force_finish_round`.
8. تصحيح نصّي المُعادِل والاستراتيجي.

**`server/index.js`**

9. تجاهل إشارة الانقطاع إذا `p.socketId !== socket.id`. ومهلة **30 ثانية** للاعب المنقطع صاحب القرار المعلّق (يشمل الروحاني)، ثم `skipCharacterDecision` أو `skipSpiritualist`. رجوعه يلغي المهلة، واللاعب المتصل ما عليه مهلة.

**`public/player.html`**

10. العتبة والحد الأقصى من السيرفر. و`commitPool` يحتفظ بالاختيار عند الرفض ويمنع الضغط المزدوج، والخطأ يظهر قرب الزر عبر `toast` الموجودة.
11. نافذة الكشف توضّح أن النتيجة ممكن تتغير بالبطاقات حتى يحسم القبطان.
12. زر «اعرض الهوية» ينزّل للبطاقة، ويُضاف في نافذة الروحاني. تصحيح التلميحات، وحفظ اختيار الهدف (بنفس طريقة `paintPanel`)، وقائمة المهرّب = القبطان والمساعد فقط.

**`test/`**

13. ملف جديد `character-abilities-test.js` للسيناريوهات 1–8، وتحديث الاختبارات الأربعة المذكورة في القسم 8.

### المرحلة 2: التجمّد والقواعد (ج1–ج7)
الأولوية لـ ج1 وج2 لأنهما يوقفان اللعبة.

### المرحلة 3: الخصوصية (د1–د4)
رمز سري لكل لاعب وللراوي، وحذف `narratorOverride` القادم من الجوال، وتقليل الردود.

### التحقق بعد المرحلة 1
- `npm install` ثم `npm test`، وبقية الاختبارات بلا سيرفر، والملف الجديد.
- تشغيل السيرفر ثم `e2e.js` و`socket-3p-test.js` و`player-ready-test.js`.
- لعب فعلي بـ5 متصفحات على مقاس جوال: مُعادِل، مهرّب، روحاني، وقطع اتصال ورجوع، مع صور للنتيجة.

---

## 11) أسئلة تحتاج توضيحك

**اللي حسمته أنت:** البطاقة هي المُعادِل · التمرّد نجح · المحرّك الخفي يبقى إجبارياً · المنقطع ننتظره مدة ثم نتجاوزه.

**يؤثر على المرحلة 1 (بمشي على الافتراضي إذا ما اعترضت):**
1. مُعادِل + محرّك خفي معاً: هل يبقى الحد مسدساً واحداً؟ **الافتراضي: نعم**، لأن نص البطاقة يقول «كل لاعب يكشف مسدساً واحداً كحد أقصى».
2. مدة انتظار المنقطع: **الافتراضي 30 ثانية**.

**يفيدني لو تتذكر:**

3. لما ضاع المسدسان، هل طلع للجميع إعلان تفعيل المُعادِل؟ وهل أحد استخدم المحرّك الخفي؟ وكم كان عددكم؟
4. أي قدرات بالاسم ما ظهرت؟ وهل كان جوال صاحبها قافل أو توّه راجع؟

**لاحقاً (المرحلة 2):**

5. رئيس البحّارة: هل يُسمح له بعد فشل التمرّد أيضاً؟ البطاقة تقول «قبل سحب الأوراق»، والكود يقفلها عند أول تصويت.
6. الأرشيفي: هل يقدر يختار نفسه إذا كان القبطان أو المساعد؟ الكود يمنع، والبطاقة ما تمنع.

