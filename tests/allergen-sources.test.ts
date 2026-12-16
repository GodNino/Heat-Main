import test from 'node:test';
import assert from 'node:assert/strict';
import { readSources, writeSources, suggestSources, sourceChoices, fromLine, leaveOutLine, madeWithout, SOURCES_KEY, uniqueNames } from '../lib/allergen-sources.ts';
import type { MenuItem } from '../lib/menu.ts';

const recipes = 'A crab roll.\n\nSauce breakdown: Spicy mayo: kewpie, sriracha\nEel sauce: soy, mirin, bonito';

test('HEAT suggests where an allergen comes from, from the ingredients and the sauces', () => {
  const ingredients = ['Snow crab', 'Avocado', 'Eel', 'Spicy mayo', 'Sesame seeds'];
  assert.deepEqual(suggestSources('Shellfish', ingredients, recipes), ['Snow crab']);
  assert.deepEqual(suggestSources('Sesame', ingredients, recipes), ['Sesame seeds']);
  assert.deepEqual(suggestSources('Egg', ingredients, recipes), ['Spicy mayo']);
  assert.deepEqual(suggestSources('Fish', ingredients, recipes), ['Eel sauce'], 'a sauce recipe counts');
  assert.deepEqual(suggestSources('Shellfish (CC)', ingredients, recipes), [], 'cross-contact is not in the recipe');
  assert.deepEqual(suggestSources('Something odd', ingredients, recipes), []);
  assert.deepEqual(sourceChoices(ingredients, recipes), ['Snow crab', 'Avocado', 'Eel', 'Spicy mayo', 'Sesame seeds', 'Eel sauce']);
});

test('sources are saved and read back, and broken or stale ones read as nothing', () => {
  const saved = writeSources([
    { note: 'Shellfish', from: ['Snow crab', ' Snow crab '], out: 'no', why: '' },
    { note: 'Sesame', from: ['Sesame seeds'], out: 'yes', why: '' },
    { note: 'Egg', from: [], out: '', why: '' },
  ], 'Chef Kenji', '2026-12-15');
  const read = readSources({ [SOURCES_KEY]: saved });
  assert.equal(read.list.length, 2, 'an empty source is not kept');
  assert.deepEqual(read.list[0].from, ['Snow crab'], 'no doubles');
  assert.equal(read.by, 'Chef Kenji');
  assert.equal(readSources({ [SOURCES_KEY]: saved }, ['Shellfish']).list.length, 1, 'a note no longer on the dish loses its source');
  assert.equal(readSources({ [SOURCES_KEY]: '{oops' }).list.length, 0);
  assert.equal(readSources(null).list.length, 0);
  assert.equal(writeSources([], 'x', 'y'), '');
});

test('the card lines say where it comes from and whether it can be left out', () => {
  assert.equal(fromLine({ note: 'Fish', from: ['Eel', 'Eel sauce'], out: 'no', why: '' }), 'from Eel, Eel sauce');
  assert.equal(fromLine({ note: 'Shellfish (CC)', from: [], out: 'ask', why: 'Shared fryer' }), 'Shared fryer');
  assert.equal(fromLine(null), '');
  assert.equal(leaveOutLine({ note: 'Sesame', from: ['Sesame seeds'], out: 'yes', why: '' }), 'Can be left out. Ask for it without sesame seeds.');
  assert.equal(leaveOutLine({ note: 'Shellfish', from: ['Snow crab'], out: 'no', why: '' }), "Can't be left out.");
});

const dish = (over: Partial<MenuItem> = {}): MenuItem => ({id: 'd', restaurant_id: 'r', name: 'Dragon Roll', description: 'A crab roll with avocado.', ingredients: ['Snow crab', 'Avocado', 'Spicy mayo', 'Sesame seeds', 'Sushi rice'], allergens: ['Shellfish', 'Egg', 'Sesame'], content_type: 'food', photo_path: null, ...over});
const withSources = (list: Parameters<typeof writeSources>[0], over: Partial<MenuItem> = {}) => dish({...over, details: {[SOURCES_KEY]: writeSources(list, 'Gaby', '2026-12-16')}});

test('a dish can be made without an allergy only when the kitchen said it can be left out and nothing else has it', () => {
  const item = withSources([
    {note: 'Sesame', from: ['Sesame seeds'], out: 'yes', why: ''},
    {note: 'Shellfish', from: ['Snow crab'], out: 'no', why: ''},
    {note: 'Egg', from: ['Spicy mayo'], out: 'ask', why: ''},
  ]);
  assert.deepEqual(madeWithout(item, ['Sesame']), ['Sesame seeds']);
  assert.equal(madeWithout(item, ['Shellfish']), null, 'a "no" stays do not serve');
  assert.equal(madeWithout(item, ['Egg']), null, '"ask the kitchen" is not a yes');
  assert.equal(madeWithout(item, ['Sesame', 'Shellfish']), null, 'every allergy has to come out');
  assert.equal(madeWithout(dish(), ['Sesame']), null, 'no confirmed source, no promise');
  assert.equal(madeWithout(item, ['Soy']), null, 'a dish that was fine is not "made without" anything');
  // The allergen is somewhere the kitchen didn't list: the normal check still finds it.
  assert.equal(madeWithout(withSources([{note: 'Sesame', from: ['Sesame seeds'], out: 'yes', why: ''}], {description: 'Finished with sesame oil.'}), ['Sesame']), null);
  // Cross-contact is never "made without".
  assert.equal(madeWithout(withSources([{note: 'Sesame', from: ['Sesame seeds'], out: 'yes', why: ''}], {allergens: ['Sesame', 'Sesame (CC)']}), ['Sesame']), null);
  // A sauce can be left off.
  const sauced = withSources([{note: 'Egg', from: ['Spicy mayo'], out: 'yes', why: ''}], {ingredients: ['Snow crab', 'Avocado'], allergens: ['Egg'], description: 'A roll.\n\nSauces and component recipes:\nSpicy mayo: kewpie, sriracha'});
  assert.deepEqual(madeWithout(sauced, ['Egg']), ['Spicy mayo']);
});

test('choices: a name that differs only in capitals or a trailing full stop shows once', () => {
  const ingredients = ['Hokkaido Scallops', 'white fish', 'wasabi leche de tigre', 'furikake.'];
  const description = 'Scallops and white fish.\n\nSauces and component recipes:\nWasabi leche de tigre: lime, wasabi, sesame oil';
  assert.deepEqual(sourceChoices(ingredients, description), ['Hokkaido Scallops', 'white fish', 'wasabi leche de tigre', 'furikake']);
  assert.deepEqual(suggestSources('Sesame seeds/oil', ingredients, description), ['wasabi leche de tigre']);
  assert.deepEqual(uniqueNames(['Wasabi leche de tigre', 'wasabi leche de tigre ', 'furikake.', 'Furikake']), ['Wasabi leche de tigre', 'furikake']);
});
