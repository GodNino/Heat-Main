import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksAllergy, isTyped, matchAsk } from '../lib/tutor-ask.ts';

const menu = ['Salmon Tiradito', 'Salmon Nigiri', 'Avocado Salmon Roll', 'Jalapeño Ceviche', 'Lomo a lo Pobre', 'Shrimp Roll', 'House Red Wine'].map((name, i) => ({id: String(i), name}));
const names = (text: string) => matchAsk(text, menu).dishes.map(d => d.name);

test('Only a dish name lists the dishes, those that start with it first', () => {
  assert.equal(matchAsk('salm', menu).kind, 'name');
  assert.deepEqual(names('salmon'), ['Salmon Nigiri', 'Salmon Tiradito', 'Avocado Salmon Roll']);
  assert.deepEqual(names('salmon tir'), ['Salmon Tiradito']);
  assert.deepEqual(names('jalapeno'), ['Jalapeño Ceviche']);
  assert.deepEqual(names('lomo a lo'), ['Lomo a lo Pobre']);
});

test('A question finds the dish named in it, in English and Spanish', () => {
  const q = matchAsk('is the salmon tiradito spicy?', menu);
  assert.equal(q.kind, 'question');
  assert.deepEqual(q.dishes.map(d => d.name), ['Salmon Tiradito']);
  assert.equal(q.allergy, false);
  assert.deepEqual(names('¿qué lleva el ceviche de jalapeño?'), ['Jalapeño Ceviche']);
  assert.equal(names('what goes with the salmon').length, 3);
});

test('A question with no dish offers none, even when it shares a common word with a name', () => {
  for (const text of ['how do I open a wine bottle?', 'what is our story?', 'which roll should I recommend?', 'cómo sirvo el vino?']) {
    assert.equal(matchAsk(text, menu).kind, 'question');
    assert.deepEqual(names(text), [], text);
  }
});

test('An allergy question is seen as one, but the dish name itself is not', () => {
  assert.equal(matchAsk('does the salmon tiradito have nuts?', menu).allergy, true);
  assert.equal(matchAsk('is the salmon tiradito safe for a dairy allergy', menu).allergy, true);
  assert.equal(matchAsk('¿el tiradito de salmón tiene mariscos?', menu).allergy, true);
  assert.equal(matchAsk('how do I describe the shrimp roll?', menu).allergy, false);
  assert.equal(asksAllergy('is there gluten in it'), true);
});

test('Too little typed shows nothing, and typed words are marked', () => {
  assert.equal(matchAsk(' s ', menu).kind, 'empty');
  assert.equal(matchAsk('?', menu).kind, 'empty');
  assert.equal(isTyped('Salmon', ['salm'], false), true);
  assert.equal(isTyped('Salmon', ['salm'], true), false);
  assert.equal(isTyped('Nigiri', ['salmon'], false), false);
});

const kitchen = [{id: 'a', name: 'Sake Nigiri', ingredients: ['Salmon', 'sushi rice']}, {id: 'b', name: 'Osaka Roll', ingredients: ['smoked salmon', 'avocado']}, {id: 'c', name: 'Tuna Tartare', ingredients: ['tuna', 'soy']}, {id: 'd', name: 'Wagyu', ingredients: ['beef', 'tuna sauce']}];
const has = (text: string) => { const m = matchAsk(text, kitchen); return [m.dishes.map(d => d.name), m.within.map(d => d.name)]; };

test('An ingredient finds the dishes that have it, after the dishes named after it', () => {
  assert.deepEqual(has('salmon'), [[], ['Osaka Roll', 'Sake Nigiri']]);
  assert.deepEqual(has('tuna'), [['Tuna Tartare'], ['Wagyu']]);
  assert.deepEqual(has('which dishes have salmon?'), [[], ['Osaka Roll', 'Sake Nigiri']]);
  assert.deepEqual(has('how do I pour soy?'), [[], []]);
});

test('An allergy question is never answered with a list made from the ingredients', () => {
  assert.deepEqual(has('which dishes have salmon for a fish allergy?'), [[], []]);
});

test('Every dish found is there, so the screen can say how many', () => {
  assert.equal(matchAsk('dish', Array.from({length: 9}, (_, i) => ({id: String(i), name: `Dish ${i}`}))).dishes.length, 9);
});
