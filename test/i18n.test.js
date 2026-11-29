import test from 'node:test';
import assert from 'node:assert/strict';
import { I18N, LANGS } from '../public/i18n.js';
import { buildPlan } from '../src/plan.js';

const enKeys = Object.keys(I18N.en);

test('every language has exactly the same keys as English', () => {
  for (const { code } of LANGS) {
    const keys = Object.keys(I18N[code]);
    assert.deepEqual(enKeys.filter((k) => !keys.includes(k)), [], `${code} is missing keys`);
    assert.deepEqual(keys.filter((k) => !enKeys.includes(k)), [], `${code} has extra keys`);
    for (const k of keys) assert.ok(String(I18N[code][k]).trim().length > 0, `${code}.${k} is empty`);
  }
});

test('every translation key the plan engine can emit exists', () => {
  const profiles = [];
  for (const diet of ['standard', 'vegetarian', 'vegan'])
    for (const goal of ['lose', 'maintain', 'gain'])
      for (const snack of [true, false])
        profiles.push({ sex: 'female', age: 40, heightCm: 165, weightKg: 70, activity: 'light', goal, diet, wake: '06:00', snack });
  profiles.push({ sex: 'male', age: 25, heightCm: 180, weightKg: 52, activity: 'very', goal: 'lose', diet: 'standard', wake: '06:00', snack: true });
  profiles.push({ sex: 'male', age: 25, heightCm: 170, weightKg: 140, activity: 'sedentary', goal: 'lose', diet: 'standard', wake: '06:00', snack: true });

  const needed = new Set();
  for (const p of profiles) {
    const plan = buildPlan(p);
    plan.warnings.forEach((w) => needed.add(`res.warn.${w}`));
    needed.add(`res.bmi.${plan.metrics.bmiCategory}`);
    for (const m of plan.meals) {
      needed.add(`res.meal.${m.id}`);
      m.tips.forEach((k) => needed.add(k));
      for (const [g, items] of Object.entries(m.foods)) {
        needed.add(`res.group.${g}`);
        items.forEach((f) => needed.add(`food.${f}`));
      }
    }
    for (const v of plan.vitamins) {
      needed.add(`vit.${v.id}.name`);
      needed.add(`vit.${v.id}.tip`);
      needed.add(`slot.${v.slot}`);
      needed.add(`res.pri.${v.priority}`);
    }
  }
  for (const k of needed) assert.ok(enKeys.includes(k), `missing translation key: ${k}`);
});

test('RTL languages are flagged', () => {
  assert.equal(LANGS.find((l) => l.code === 'ar').dir, 'rtl');
  assert.equal(LANGS.find((l) => l.code === 'ku').dir, 'rtl');
  assert.equal(LANGS.find((l) => l.code === 'en').dir, 'ltr');
});
