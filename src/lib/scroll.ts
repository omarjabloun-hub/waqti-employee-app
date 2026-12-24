/* Where the page stands: the line of the bottom bar follows it (ui/Flow.tsx). */

/** A part is "here" once its head is above this share of the screen; the line starts to move a little before. */
const LINE = 0.38;
const LEAD = 0.22;

/** Where the page is, as a number: 1.4 is on the way from the second part to the third. */
export function stops(tops: number[], height: number, calm = false): { input: number[]; output: number[] } {
  const input = [0];
  const output = [0];
  for (let i = 1; i < tops.length; i++) {
    const to = tops[i] - height * LINE;
    const from = to - (calm ? 1 : height * LEAD);
    // Always growing, even before the parts have been measured.
    const a = Math.max(from, input[input.length - 1] + 1);
    input.push(a, Math.max(to, a + 1));
    output.push(i - 1, i);
  }
  return { input, output };
}
