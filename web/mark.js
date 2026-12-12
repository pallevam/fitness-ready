// The Ready mark: four bars, one for each check, cut by a single slanting line, the
// cursor that runs through all of them. It never changes with the day. The day's own
// verdict is drawn with the same four bars uncut (verdictMark in charts.js), so the
// two are related at a glance and never mistaken for each other.

const CUT = 2, SLANT = 1.1, BAR = 3, STEP = 4;
const path = Array.from({ length: 4 }, (_, i) => {
  const y = 0.5 + i * STEP, left = 10.6 - i * 1.45;
  return `M0 ${y}H${left}l-${SLANT} ${BAR}H0ZM${left + CUT} ${y}H16v${BAR}H${(left + CUT - SLANT).toFixed(2)}Z`;
});
export const mark = (size = 20) => `<svg class="ready-mark" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true">${path.map((d) => `<path d="${d}"/>`).join("")}</svg>`;
