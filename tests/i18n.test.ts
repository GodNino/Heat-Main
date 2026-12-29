import { test } from "node:test";
import assert from "node:assert/strict";
import { translateText } from "../lib/i18n-es.ts";

test("interface text turns Spanish and keeps the spaces around it", () => {
  assert.equal(translateText("Home"), "Inicio");
  assert.equal(translateText("  Take the tour "), "  Ver el tour ");
  assert.equal(translateText("Sign in to prepare your team for the next service."), "Inicia sesión para preparar a tu equipo para el próximo servicio.");
});

test("allergens read in Spanish everywhere, including capital badges and CC notes", () => {
  assert.equal(translateText("Shellfish"), "Mariscos");
  assert.equal(translateText("FISH"), "PESCADO");
  assert.equal(translateText("Sesame (CC)"), "Ajonjolí (CC)");
});

test("the automatic quiz's questions keep the dish name", () => {
  assert.equal(translateText("Which menu category contains Yellowtail Tiradito?"), "¿En qué categoría del menú está Yellowtail Tiradito?");
  assert.equal(translateText("What do the recorded allergen notes say for Crispy Rice? (CC means cross-contamination.)"), "¿Qué dicen las notas de alérgenos de Crispy Rice? (CC significa contaminación cruzada.)");
  assert.equal(translateText("Free trial · 1 day left"), "Prueba gratis · queda 1 día");
  assert.equal(translateText("Submit dinner report"), "Enviar reporte de cena");
});

test("what a restaurant writes, and anything unknown, is left exactly as it is", () => {
  assert.equal(translateText("Yellowtail Tiradito"), null);
  assert.equal(translateText("Thin-sliced yellowtail dressed at the pass with citrus soy."), null);
  assert.equal(translateText("   "), null);
});

test("every allergen badge code has its own Spanish code, and none means two things", async () => {
  const {allergenCode} = await import("../lib/allergies.ts");
  // One note per code in lib/allergies.ts.
  const notes = ["Shellfish", "Fish", "Gluten", "Garlic", "Sesame", "Peanuts", "Tree nuts", "Egg", "Dairy", "Soy", "Pork", "Mushroom", "Sunflower",
    "Cilantro", "Mustard", "Avocado", "Spicy", "Coconut", "Ginger", "Chili", "Nightshade", "Pineapple", "Cucumber", "Honey", "Cinnamon", "Sulfites"];
  const english = new Set(notes.map(allergenCode));
  const spanish = new Map<string, string>();
  for (const code of english) {
    const es = translateText(code);
    assert.ok(es && /^[A-ZÑ]{3}$/.test(es), `${code} has no Spanish code (got ${es})`);
    assert.ok(!spanish.has(es!), `${code} and ${spanish.get(es!)} share the Spanish code ${es}`);
    spanish.set(es!, code);
  }
  assert.equal(translateText("PIN"), "PIÑ", "pineapple, not the chat word FIJAR");
  assert.equal(translateText("HON"), "MIE", "honey is miel");
  assert.equal(translateText("MSH"), "HGO", "mushrooms never show HON, which is honey in English");
  for (const [es, code] of spanish) if (english.has(es)) assert.equal(es, code, `Spanish ${es} reads as a different English code`);
});

test("the Allergy check's names and reasons read in Spanish", () => {
  for (const [en, es] of [["Honey", "Miel"], ["Pineapple", "Piña"], ["Cinnamon", "Canela"], ["Nightshade", "Solanáceas"]]) assert.equal(translateText(en), es);
  assert.equal(translateText("Fish: Possible fish source in the recorded ingredients or recipe; confirm the exact component with the kitchen."),
    "Pescado: Posible fuente de pescado en los ingredientes o la receta registrados; confirma el componente exacto con la cocina.");
  assert.equal(translateText("Tree nuts: Possible tree nuts source in the recorded ingredients or recipe; confirm the exact component with the kitchen."),
    "Frutos de árbol: Posible fuente de frutos de árbol en los ingredientes o la receta registrados; confirma el componente exacto con la cocina.");
  assert.equal(translateText("Gluten: Gluten (cross-contamination)"), "Gluten: Gluten (contaminación cruzada)");
  assert.equal(translateText("Shellfish: Shellfish"), "Mariscos: Mariscos");
  assert.equal(translateText("Fish: fish"), "Pescado: fish", "the manager's own note stays as written");
  assert.equal(translateText("Tree nuts: Recipe mentions nuts; nut type needs confirmation."), "Frutos de árbol: La receta menciona nueces; hay que confirmar de qué tipo.");
  assert.equal(translateText("Recorded as having no allergens. Confirm preparation with the bar before offering."), "Registrado sin alérgenos. Confirma la preparación con el bar antes de ofrecerlo.");
  assert.equal(translateText("Clear selections (2)"), "Borrar selección (2)");
  assert.equal(translateText("Gluten + Fish · 70 dishes checked"), "Gluten + Pescado · 70 platos revisados");
  assert.equal(translateText("3 do not offer · 1 cross-contamination risk · 0 need review · 7 with no allergen found"), "3 no ofrecer · 1 con riesgo de contaminación cruzada · 0 por revisar · 7 sin alérgeno encontrado");
  assert.equal(translateText("Confirm all guest allergies and preparation with the bar. Notes marked with ! indicate cross-contamination (CC)."),
    "Confirma todas las alergias del cliente y la preparación con el bar. Las notas con ! indican contaminación cruzada (CC).");
});

test("every sentence the Allergy check can write has a Spanish version", async () => {
  const {assessAllergies} = await import("../lib/allergies.ts");
  const item = (over: object) => ({id: "x", restaurant_id: "r", name: "Dish", description: "", photo_path: null, content_type: "food", ingredients: ["rice"], allergens: [], ...over}) as never;
  const cases = [
    assessAllergies(item({ingredients: ["salmon", "rice"], allergens: ["Soy"]}), ["Fish"]),
    assessAllergies(item({allergens: ["Nuts"], ingredients: ["walnut crumble"]}), ["Peanuts"]),
    assessAllergies(item({allergens: ["Allium"]}), ["Garlic"]),
    assessAllergies(item({allergens: ["None"]}), ["Egg"]),
    assessAllergies(item({allergens: ["Soy"]}), ["Egg", "Fish"]),
    assessAllergies(item({allergens: []}), ["Egg"]),
    assessAllergies(item({content_type: "wine", allergens: []}), ["Sulfites"]),
    assessAllergies(item({content_type: "cocktails", allergens: []}), ["Egg"]),
    assessAllergies(item({}), []),
  ];
  for (const reason of cases.flatMap(c => c.reasons)) {
    const es = translateText(reason);
    assert.ok(es && es !== reason, `no Spanish for: ${reason}`);
  }
});

test("Tonight, one screen, speaks Spanish", () => {
  for (const [en, es] of [
    ["Tonight's team", "El equipo de hoy"],
    ["Create section 4 for Ana", "Crear sección 4 para Ana"],
    ["3 of 20 tables", "3 de 20 mesas"],
    ["1 server · 2 S.A.s", "1 mesero · 2 S.A."],
    ["4 of 9 jobs named, not sent yet.", "4 de 9 tareas asignadas, todavía sin enviar."],
    ["4 jobs have no time yet: set it in Setup.", "4 tareas no tienen hora todavía: ponla en Configurar."],
    ["Side work sent at 4:12 PM. Changes go out as you make them.", "Side work enviado a las 4:12 PM. Los cambios salen al momento."],
    ["Closes", "Cierra"],
  ]) assert.equal(translateText(en), es);
});

test("Tonight's side work board speaks Spanish", () => {
  for (const [en, es] of [
    ["Still to give", "Por asignar"],
    ["4 of 9 left", "4 de 9 por asignar"],
    ["Tap a job, then the person who does it.", "Toca una tarea y luego a la persona que la hace."],
    ["Now tap who does", "Ahora toca quién hace"],
    ["No side work yet", "Sin side work todavía"],
  ]) assert.equal(translateText(en), es);
});

test("deleting a section asks first, in Spanish too", () => {
  assert.equal(translateText("Delete section 3? Its tables go back to free and nobody works it."), "¿Borrar la sección 3? Sus mesas quedan libres y nadie la trabaja.");
  assert.equal(translateText("Keep the section"), "Mantener la sección");
  assert.equal(translateText("Delete"), "Eliminar");
});

test("Tonight's side work grid speaks Spanish", () => {
  for (const [en, es] of [
    ["Side work", "Side work"],
    ["Sections", "Secciones"],
    ["Free", "Libres"],
    ["All given", "Todas asignadas"],
    ["Move from someone", "Pasar de otra persona"],
    ["Give Ana Pérez a job", "Darle una tarea a Ana Pérez"],
    ["Servers · 12", "Meseros · 12"],
    ["S.A.s · 8", "S.A. · 8"],
    ["Copy last Saturday", "Copiar el sábado pasado"],
    ["5 jobs copied from last Saturday. Look them over, then approve.", "5 tareas copiadas del sábado pasado. Revísalas y apruébalas."],
    ["1 job copied from last Monday. Look them over, then approve.", "1 tarea copiada del lunes pasado. Revísala y apruébala."],
    ["No side work from last Friday to copy.", "No hay side work del viernes pasado para copiar."],
    ["20 of 24 left", "20 de 24 por asignar"],
  ]) assert.equal(translateText(en), es);
});

test("Tonight's map-only sections speak Spanish", () => {
  for (const [en, es] of [
    ["Tap a section to see who works it, or free tables to draw one", "Toca una sección para ver quién la trabaja, o mesas libres para dibujar una"],
    ["New section 6", "Nueva sección 6"],
    ["Tables", "Mesas"],
    ["Change", "Cambiar"],
    ["Everyone is on the map.", "Todos están en el plano."],
    ["Tap a section", "Toca una sección"],
    ["Zoomed in: drag to move", "Con zoom: arrastra para moverte"],
    ["Zoom in", "Acercar"],
    ["Zoom out", "Alejar"],
  ]) assert.equal(translateText(en), es);
});

test("the redesigned Pre-shift speaks Spanish", () => {
  for (const [en, es] of [
    ["Out tonight", "Agotado hoy"],
    ["Running low", "Por acabarse"],
    ["Push tonight", "Recomendar hoy"],
    ["Type a dish to add", "Escribe un plato para agregar"],
    ["Write a note or add a dish, then post.", "Escribe una nota o agrega un plato, y luego publica."],
    ["Post again", "Publicar de nuevo"],
    ["12 people", "12 personas"],
    ["9 on today's schedule", "9 en el horario de hoy"],
    ["Status of Toro nigiri", "Estado de Toro nigiri"],
    ["Remove Toro nigiri", "Quitar Toro nigiri"],
    ["Remove row 3", "Quitar fila 3"],
    ["updated 5 minutes ago", "actualizado hace 5 minutos"],
    ["updated 1 hour ago", "actualizado hace 1 hora"],
    ["3 of 12 selected", "3 de 12 seleccionados"],
  ]) assert.equal(translateText(en), es);
});

test("the redesigned Events speaks Spanish", () => {
  for (const [en, es] of [
    ["Tell the team when I save", "Avisar al equipo al guardar"],
    ["Sent to the team 4:12 PM", "Enviado al equipo 4:12 PM"],
    ["Sent to the team Dec 12, 4:12 PM", "Enviado al equipo el 12 dic, 4:12 PM"],
    ["Sent to the team in chat.", "Enviado al equipo por el chat."],
    ["· version 2", "· versión 2"],
    ["7 picked", "7 elegidos"],
    ["3 of 12", "3 de 12"],
    ["+ 6 more", "+ 6 más"],
    ["Remind the 3", "Recordar a los 3"],
    ["Reminder sent to 3 people.", "Recordatorio enviado a 3 personas."],
    ["Add “hota” as written", "Agregar “hota” tal cual"],
    ["You were on it", "Estabas asignado"],
    ["Drafts show only to managers until you confirm them.", "Los borradores solo los ven los managers hasta que los confirmes."],
  ]) assert.equal(translateText(en), es, en);
});

test("the last English leftovers have Spanish, and side work is spelled one way", () => {
  assert.equal(translateText("We email them a link to join "), "Le enviamos por correo un enlace para unirse a ");
  assert.equal(translateText("JPG, PNG or WebP · up to 5 MB"), "JPG, PNG o WebP · hasta 5 MB");
  assert.equal(translateText("The dish could not be saved. Please try again."), "No se pudo guardar el plato. Prueba otra vez.");
  assert.equal(translateText("Enter a fire time between 1 and 240 minutes."), "Escribe un tiempo de salida entre 1 y 240 minutos.");
  assert.equal(translateText("Next: Dinner · opens 5:00 PM. Its own three steps come after lunch."), "Después: Cena · abre a las 5:00 PM. Sus tres pasos vienen después del almuerzo.");
  assert.equal(translateText("Search 75 dishes or an ingredient…"), "Buscar entre 75 platos o un ingrediente…");
  assert.equal(translateText("Your side work tonight"), "Tu side work de esta noche");
  assert.equal(translateText("Today’s side work"), "Side work de hoy");
});
