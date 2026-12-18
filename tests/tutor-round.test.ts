import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRound, pickRound, streakDays } from '../lib/tutor-round.ts';

const card = (id: string, category: string) => ({id, name: id, category});
const order = [card('a', 'Nigiris'), card('b', 'Nigiris'), card('c', 'Nigiris'), card('d', 'Rolls'), card('e', 'Rolls')];
const row = (id: string, result: 'correct' | 'partly' | 'wrong', day: string) => ({menu_item_id: id, result, missed: '', created_at: `2026-12-${day}T12:00:00Z`});

test('A round starts with what was missed, then assigned study, then new cards from one section', () => {
  const practice = [row('d', 'wrong', '10'), row('a', 'correct', '10')];
  const round = pickRound({order, practice, assigned: ['e'], size: 4});
  assert.deepEqual(round.ids, ['d', 'e', 'b', 'c']);
  assert.equal(round.toFix, 1);
  assert.equal(round.theme, 'Nigiris');
});

test('Assigned dishes already passed are left out', () => {
  const round = pickRound({order, practice: [], assigned: ['e'], passed: new Set(['e']), size: 2});
  assert.deepEqual(round.ids, ['a', 'b']);
});

test('A section round only takes cards from that section', () => {
  const round = pickRound({order, practice: [row('d', 'wrong', '10')], section: 'Nigiris'});
  assert.deepEqual(round.ids, ['a', 'b', 'c']);
});

test('When everything is practised, the oldest practised cards come back', () => {
  const practice = order.map((c, i) => row(c.id, 'correct', String(10 + i)));
  assert.deepEqual(pickRound({order, practice, size: 2}).ids, ['a', 'b']);
});

const cardText = '### Cecina Nigiri\nDescription: Cured beef with a sweet soy glaze and chive.\nAllergens: Soy';
const good = {card: 'x', prompt: 'What goes on top?', topic: 'Sauce', options: ['Sweet soy glaze', 'Yuzu kosho', 'Spicy mayo', 'Ponzu'], correct: 0, explanation: 'The sweet soy glaze.', tip: 'Smoky and salty.', basis: 'a sweet soy glaze'};

test('The coach\'s questions must quote the card, never ask about allergens, and keep one per card', () => {
  const cards = [{id: 'x', text: cardText}];
  const kept = checkRound({questions: [good, {...good, prompt: 'Another one?'}]}, cards, () => 0);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].options[kept[0].correct], 'Sweet soy glaze');
  assert.equal(kept[0].tip, 'Smoky and salty.');
  assert.equal(checkRound({questions: [{...good, basis: 'truffle butter'}]}, cards).length, 0);
  assert.equal(checkRound({questions: [{...good, prompt: 'Which allergen is in it?'}]}, cards).length, 0);
  assert.equal(checkRound({questions: [{...good, card: 'other'}]}, cards).length, 0);
  assert.equal(checkRound({questions: [{...good, tip: 'Tell guests it has soy allergens.'}]}, cards)[0].tip, '');
  assert.equal(checkRound('not json', cards).length, 0);
});

test('The streak counts days in a row up to today or yesterday', () => {
  const now = new Date('2026-12-18T15:00:00');
  const at = (d: string) => ({created_at: new Date(`2026-12-${d}T10:00:00`).toISOString()});
  assert.equal(streakDays([at('18'), at('17'), at('16'), at('14')], now), 3);
  assert.equal(streakDays([at('17'), at('16')], now), 2);
  assert.equal(streakDays([at('15')], now), 0);
});

test('The guest question comes from the card: its first allergen and whether it can be removed', async () => {
  const { guestQuestion } = await import('../lib/tutor-guest.ts');
  const sources = JSON.stringify({list: [{note: 'Soy', from: ['Sweet soy glaze'], out: 'no', why: ''}], by: '', on: ''});
  const g = guestQuestion([{id: 'x', name: 'Plain Rice', allergens: []}, {id: 'a', name: 'Cecina Nigiri', allergens: ['Fish (CC)', 'Soy'], details: {allergen_sources: sources}}], () => 0)!;
  assert.equal(g.menu_item_id, 'a');
  assert.equal(g.says, "I can't have soy. Is the Cecina Nigiri OK for me?");
  assert.equal(g.options[g.correct], "It has soy and it can't be removed. Can I suggest something else?");
  assert.equal(g.options.length, 3);
  const ask = guestQuestion([{id: 'b', name: 'Crab Roll', allergens: ['Shellfish']}], () => 0.9)!;
  assert.equal(ask.correct, 2);
  assert.equal(ask.options[ask.correct], 'It has shellfish. Let me ask the kitchen whether it can be removed.');
  assert.equal(guestQuestion([{id: 'c', name: 'Rice', allergens: ['Sesame (CC)']}]), null);
});
