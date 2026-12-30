process.env.RESOLVE_DELAY_MS = '0';
const { GameRoom } = require('../server/game/GameRoom');
const C = require('../server/game/constants');

async function testGunsClamping() {
  console.log('🐙 Testing player guns clamping and safety protections...');

  // Create a room with 6 players
  const room = new GameRoom('TEST', 'narrator', 'long');
  const players = [];
  for (let i = 0; i < 6; i++) {
    players.push(room.addPlayer(`Player${i + 1}`, `sock${i}`));
  }
  
  // Start the game
  room.start();

  function skipAllPending() {
    if (room.pausedForCharacters) {
      const pendingIds = Object.entries(room.pausedForCharacters.decisions)
        .filter(([_, status]) => status === 'pending')
        .map(([pid, _]) => pid);
      for (const pid of pendingIds) {
        room.skipCharacterDecision(pid);
      }
    }
  }

  room.finishGathering();
  skipAllPending();

  const captain = room.players.find(p => p.id === room.captainId);
  const nonCaptains = room.players.filter(p => p.id !== room.captainId);
  const player1 = nonCaptains[0];
  const player2 = nonCaptains[1];

  console.log(`Captain identified: ${captain.name}`);
  console.log(`Test players identified: ${player1.name}, ${player2.name}`);

  // 1. Verify initial guns count
  console.log(`Initial guns: ${player1.name} has ${player1.guns} guns.`);
  if (player1.guns !== C.STARTING_GUNS) {
    throw new Error(`Expected starting guns to be ${C.STARTING_GUNS}, got ${player1.guns}`);
  }

  // 2. Simulate mutiny commitment and theft scenario (Problem 1)
  console.log('\n--- Test Case: Mutiny + Theft Target Validation & Clamping ---');
  room.appointTeam(room.captainId, nonCaptains[2].id, nonCaptains[3].id);
  skipAllPending();
  
  // Players commit guns
  // Let player1 commit 2 guns
  player1.guns = 2;
  room.commitGuns(player1.id, 2);

  // Let player2 commit 1 gun
  room.commitGuns(player2.id, 1);

  // Other players commit 0
  for (const p of room.players) {
    if (p.id !== room.captainId && p.id !== player1.id && p.id !== player2.id) {
      room.commitGuns(p.id, 0);
    }
  }

  // Verify player1 uncommitted guns is 0 (he had 2 and committed 2)
  const uncommitted = room._getUncommittedGuns(player1);
  console.log(`Player1 uncommitted guns: ${uncommitted} (Expected: 0)`);
  if (uncommitted !== 0) {
    throw new Error(`Expected uncommitted guns to be 0, got ${uncommitted}`);
  }

  // Approved rule (decision 8, F10): Kleptomaniac is refused from the start of voting until the settlement, with the
  // same answer for every target (was: refused only for guns in the fist, a free gun could be stolen during the vote).
  player2.character = { id: 'kleptomaniac', revealed: false };
  const refusals = new Set();
  const tryToSteal = () => {
    const before = [player1.guns, player2.guns];
    try {
      room.activateCharacter(player2.id, { targetId: player1.id });
    } catch (e) {
      refusals.add(e.message);
      if (player1.guns !== before[0] || player2.guns !== before[1] || player2.character.revealed) {
        throw new Error('A refused theft changed balances or used the card');
      }
      return;
    }
    throw new Error('Expected Kleptomaniac to be refused during the vote');
  };
  tryToSteal();          // all guns in the fist
  player1.guns = 3;      // one gun outside the fist (total = 3, committed = 2)
  tryToSteal();
  if (refusals.size !== 1) throw new Error('The refusal tells what is in the fist: ' + [...refusals].join(' / '));
  console.log(`✓ Theft refused during the vote, same answer both times: "${[...refusals][0]}"`);

  // Reveal and resolve mutiny (this will deduct the 2 committed guns from player1)
  room.revealMutiny();
  skipAllPending();
  room.resolveMutinyOutcome(); // Deduct 2 from player1 (3 - 2 = 1)

  console.log(`After Mutiny resolved: ${player1.name} has ${player1.guns} guns.`);
  if (player1.guns !== 1) {
    throw new Error(`Expected player1 guns to be 1, got ${player1.guns}`);
  }
  // After the settlement the theft works again and moves exactly one gun
  const thief = player2.guns;
  room.activateCharacter(player2.id, { targetId: player1.id });
  if (player1.guns !== 0 || player2.guns !== thief + 1) {
    throw new Error(`Expected one gun to move after the vote, got ${player1.guns} and ${player2.guns}`);
  }
  console.log('✓ Successfully resolved mutiny and clamped guns correctly!');

  // 3. Test DISARMED clamping
  console.log('\n--- Test Case: Disarmed clamping ---');
  player1.guns = 0;
  room.navigatorId = player1.id;
  room._executeCardAction({ color: 'red', action: C.NAV_ACTIONS.DISARMED }); // Should disarm navigator
  
  if (player1.guns !== 0) {
    throw new Error(`Expected navigator guns to stay at 0, got ${player1.guns}`);
  }
  console.log('✓ Successfully clamped navigator guns to 0 on disarmed action!');

  // 4. Approved rule (F16): invalid narrator values are refused and change nothing (was: negative clamped to 0)
  console.log('\n--- Test Case: Narrator set_guns invalid values ---');
  const supply = room.generalSupply, had = player2.guns;
  for (const guns of [-5, 1.5, '2', undefined, had + supply + 1]) {
    let refused = false;
    try { room.narratorOverride('set_guns', { playerId: player2.id, guns }); } catch (e) { refused = true; }
    if (!refused || player2.guns !== had || room.generalSupply !== supply) {
      throw new Error(`Expected narrator value ${guns} to be refused without a change, got ${player2.guns}`);
    }
  }
  room.narratorOverride('set_guns', { playerId: player2.id, guns: 0 });
  if (player2.guns !== 0 || room.generalSupply !== supply + had) throw new Error('Guns were not returned to the supply');
  console.log('✓ Invalid narrator values refused; guns move only to and from the supply');

  console.log('\n✅ All gun safety and validation tests passed successfully!');
  process.exit(0);
}

testGunsClamping().catch(e => {
  console.error('✗ Test failed:', e.stack);
  process.exit(1);
});
