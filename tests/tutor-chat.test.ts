import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partsOf } from '../lib/tutor-chat.ts';

test('A scene keeps only the action; what the guest says there joins the guest card', () => {
  const parts = partsOf('Scene: The guest smiles and reaches for the menu. "Good to know. Our friend has a **truffle allergy**."\nGuest: Could you tell us exactly what\'s in it, and whether it\'s safe for her?\nTip: **Nice!** Check the spice level with the kitchen.\nWant to go again?');
  assert.deepEqual(parts.map(p => p.kind), ['scene', 'guest', 'tip', 'coach']);
  assert.equal(parts[0].text, 'The guest smiles and reaches for the menu');
  assert.equal(parts[1].text, "Good to know. Our friend has a **truffle allergy**. Could you tell us exactly what's in it, and whether it's safe for her?");
  assert.equal(parts[2].text, '**Nice!** Check the spice level with the kitchen.');
});

test('Labels in bold or Spanish work, and a reply without labels is one coach line', () => {
  assert.deepEqual(partsOf('**Escena:** *(Se sientan)*\n**Cliente:** "¿Qué nos recomiendas?"').map(p => [p.kind, p.text]), [['scene', 'Se sientan'], ['guest', '¿Qué nos recomiendas?']]);
  assert.deepEqual(partsOf('The **Ceviche** has fish.\n\nWant to try?').map(p => p.kind), ['coach']);
});
