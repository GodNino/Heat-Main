// New hires in training (089; mockup docs/mockups/training-nuevo-hire.html): a person is in training from
// starts_on up to the day before live_on. Days are the restaurant's dates ("YYYY-MM-DD").
export type Training = {user_id?: string; starts_on: string; live_on: string};

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
export const inTraining = (t: Training | undefined, day: string) => !!t && day >= t.starts_on && day < t.live_on;
// "Day 5 of 14".
export const trainingDay = (t: Training, day: string) => ({day: dayNumber(day) - dayNumber(t.starts_on) + 1, of: dayNumber(t.live_on) - dayNumber(t.starts_on)});
export const plusDays = (day: string, n: number) => new Date((dayNumber(day) + n) * 86_400_000).toISOString().slice(0, 10);
