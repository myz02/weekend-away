export const budgetSettings = {
  flight: {min:400, max:3000, step:100, initial:1200},
  rail: {min:100, max:800, step:50, initial:300},
};

export function readModeBudgets(raw) {
  let saved;
  try { saved = JSON.parse(raw); } catch {}
  return Object.fromEntries(Object.entries(budgetSettings).map(([mode, {min,max,step,initial}]) => {
    const amount = saved?.[mode];
    return [mode, Number.isInteger(amount) && amount >= min && amount <= max && (amount-min)%step === 0 ? amount : initial];
  }));
}
