// A longer fuzz than the unit tests: hostile plans across every target type, and corrupted
// save and level files. Prints a count and exits non-zero on the first problem.
import fc from 'fast-check';
import { generateBuilding } from '../src/buildings/generator.js';
import { createRun } from '../src/sim/engine.js';
import { standardMember } from '../src/crew/members.js';
import { laneArb, checkInvariants } from '../test/helpers/fuzz.js';
import { BUILDING_TYPE_IDS } from '../src/data/buildingTypes.js';
import { deserialize, serialize, defaultSave } from '../src/save/save.js';
import { encodeLevel, decodeLevel } from '../src/save/levelCodec.js';
import { newCampaign } from '../src/campaign/campaign.js';

const RUNS = Number(process.argv[2] ?? 200);
const crew = () => [standardMember('safecracker'), standardMember('hacker')];
let plans = 0;

for (const type of BUILDING_TYPE_IDS) {
  const B = generateBuilding({ seed: 'fuzzlong', type, difficulty: 2 });
  fc.assert(
    fc.property(laneArb, laneArb, (a, b) => {
      const world = createRun(
        B,
        crew(),
        { lanes: { safecracker: a, hacker: b } },
        { tuning: { maxHeistTime: 400 } },
      );
      while (!world.outcome) world.step();
      const problems = checkInvariants(world);
      if (problems.length) throw new Error(problems.join('; '));
      plans++;
    }),
    { numRuns: Math.ceil(RUNS / BUILDING_TYPE_IDS.length) },
  );
}
console.log(`${plans} hostile plans ran clean.`);

// Flip bytes in real files. Loading may refuse, but it must never throw.
const save = defaultSave();
save.campaign = newCampaign('fuzz');
const saveText = serialize(save);
const levelText = encodeLevel(generateBuilding({ seed: 'fuzzcode', type: 'lab' }));
let corrupt = 0;
fc.assert(
  fc.property(
    fc.array(fc.tuple(fc.nat(), fc.integer({ min: 32, max: 126 })), { minLength: 1, maxLength: 8 }),
    fc.boolean(),
    (edits, chop) => {
      for (const text of [saveText, levelText]) {
        const chars = [...text];
        for (const [at, ch] of edits) chars[at % chars.length] = String.fromCharCode(ch);
        const bad = chop ? chars.slice(0, chars.length - (edits[0][0] % 200)).join('') : chars.join('');
        deserialize(bad);
        decodeLevel(bad);
        corrupt++;
      }
    },
  ),
  { numRuns: RUNS },
);
console.log(`${corrupt} corrupted files handled without a crash.`);
