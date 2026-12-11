// The starting budget for a new household. The app fills in everything else on first load.
function defaultState(name, household) {
  return {
    setup: false,
    hh: { name: household || '', cur: 'P', curName: 'Pula', deps: [] },
    tax: { mode: 'bands', label: 'PAYE', flat: 0, bands: [[48000, 0], [84000, 5], [120000, 12.5], [156000, 18.75], [null, 25]] },
    people: [{ id: 'p1', name: name || 'Member 1', pay: { basic: 0, allow: 0, allowOn: false, allowName: 'Allowance', pensionPct: 0, pensionName: 'Pension fund', taxManual: 0, check: 0, earn: [], ded: [], ben: [] }, income: [], items: [] }],
    nextId: 100,
    ym: '',
    savings: { name: 'Savings account', opening: 0, goal: 0, goalName: '', tx: [] },
    log: []
  };
}
module.exports = { defaultState };
