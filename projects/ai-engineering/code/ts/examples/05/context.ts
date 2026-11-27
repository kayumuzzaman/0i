// EXAMPLE token counts. A real app reads them from the API's usage fields.
const window = 8192;
const reply = 1024;
const system = 600;
const turns = [900, 1300, 1100, 1600, 1500, 1400];

console.log(`window ${window}; ${reply} reserved for the reply`);
// #region history
let input = system;
for (const [i, added] of turns.entries()) {
  input += added; // every earlier turn is sent again
  const left = window - input - reply;
  const note = left < 0 ? "  <- does not fit" : "";
  console.log(`turn ${i + 1}: input ${input}, left ${left}${note}`);
}
// #endregion history
