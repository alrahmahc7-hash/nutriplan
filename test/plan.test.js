import test from 'node:test';
import assert from 'node:assert/strict';
import { bmr, bmi, validateProfile, buildPlan } from '../src/plan.js';

const base = {
  sex: 'male', age: 30, heightCm: 180, weightKg: 80,
  activity: 'sedentary', goal: 'maintain', diet: 'standard', wake: '07:00', snack: true,
};

test('Mifflin-St Jeor BMR matches a hand calculation', () => {
  // 10*80 + 6.25*180 - 5*30 + 5 = 1780
  assert.equal(bmr(base), 1780);
  assert.equal(bmr({ ...base, sex: 'female' }), 1614);
});

test('BMI is computed from height and weight', () => {
  assert.equal(Math.round(bmi(base) * 10) / 10, 24.7);
});

test('maintenance target equals TDEE (rounded to 10)', () => {
  const plan = buildPlan(base);
  assert.equal(plan.metrics.tdee, Math.round(1780 * 1.2));
  assert.equal(plan.metrics.targetKcal, 2140);
});

test('weight loss uses a capped deficit and never goes below the safe floor', () => {
  const lose = buildPlan({ ...base, goal: 'lose' });
  assert.ok(lose.metrics.targetKcal < lose.metrics.tdee);
  assert.ok(lose.metrics.tdee - lose.metrics.targetKcal <= 560);
  assert.ok(lose.metrics.weeklyChangeKg >= -0.6);

  const small = buildPlan({ ...base, sex: 'female', age: 70, heightCm: 150, weightKg: 62, goal: 'lose' });
  assert.ok(small.metrics.targetKcal >= 1200);
  assert.ok(small.warnings.includes('floor_applied'));
});

test('underweight users are never given a weight-loss plan', () => {
  const plan = buildPlan({ ...base, weightKg: 52, goal: 'lose' }); // BMI ~16
  assert.equal(plan.goalApplied, 'maintain');
  assert.ok(plan.warnings.includes('underweight_no_loss'));
  assert.ok(plan.metrics.weeklyChangeKg >= 0);
});

test('weight gain adds a modest surplus', () => {
  const gain = buildPlan({ ...base, goal: 'gain' });
  assert.ok(gain.metrics.targetKcal - gain.metrics.tdee <= 310);
  assert.ok(gain.metrics.weeklyChangeKg > 0);
});

test('macros add up to roughly the calorie target', () => {
  const m = buildPlan({ ...base, activity: 'moderate' }).metrics;
  const kcal = m.proteinG * 4 + m.carbsG * 4 + m.fatG * 9;
  assert.ok(Math.abs(kcal - m.targetKcal) < 30, `${kcal} vs ${m.targetKcal}`);
});

test('meal calories add up to the target with and without a snack', () => {
  for (const snack of [true, false]) {
    const plan = buildPlan({ ...base, snack });
    const sum = plan.meals.reduce((s, x) => s + x.kcal, 0);
    assert.ok(Math.abs(sum - plan.metrics.targetKcal) <= 15);
    assert.equal(plan.meals.length, snack ? 4 : 3);
  }
});

test('meal times follow the wake-up time', () => {
  const plan = buildPlan({ ...base, wake: '06:30' });
  assert.deepEqual(plan.meals.map((m) => m.time), ['07:30', '11:30', '15:30', '18:30']);
});

test('vegan plans contain no animal foods', () => {
  const animal = ['eggs', 'chicken', 'fish', 'beef', 'yogurt', 'cheese'];
  const plan = buildPlan({ ...base, diet: 'vegan' });
  for (const meal of plan.meals) {
    for (const items of Object.values(meal.foods)) {
      for (const f of items) assert.ok(!animal.includes(f), `${f} in vegan plan`);
    }
  }
  assert.equal(plan.vitamins.find((v) => v.id === 'b12').priority, 'recommended');
});

test('vegetarian plans contain no meat or fish', () => {
  const plan = buildPlan({ ...base, diet: 'vegetarian' });
  for (const meal of plan.meals)
    for (const items of Object.values(meal.foods))
      for (const f of items) assert.ok(!['chicken', 'fish', 'beef'].includes(f));
});

test('iron and calcium are never scheduled in the same slot', () => {
  const v = buildPlan(base).vitamins;
  const slot = (id) => v.find((x) => x.id === id).slot;
  assert.notEqual(slot('iron'), slot('calcium'));
  assert.notEqual(slot('iron'), slot('zinc'));
  assert.equal(slot('magnesium'), 'bed');
});

test('every meal has tips and every vitamin has a time', () => {
  const plan = buildPlan(base);
  for (const m of plan.meals) assert.ok(m.tips.length >= 2);
  for (const v of plan.vitamins) assert.match(v.time, /^\d\d:\d\d$/);
});

test('validation rejects minors and out-of-range values', () => {
  assert.equal(validateProfile({ ...base, age: 15 }).errors[0].code, 'age_under_18');
  assert.equal(validateProfile({ ...base, age: 90 }).errors[0].code, 'age_range');
  assert.equal(validateProfile({ ...base, heightCm: 20 }).errors[0].code, 'height_range');
  assert.equal(validateProfile({ ...base, weightKg: 5 }).errors[0].code, 'weight_range');
  assert.equal(validateProfile({ ...base, wake: '25:00' }).errors[0].code, 'invalid_wake');
  assert.equal(validateProfile({ ...base, goal: 'bulk' }).errors[0].code, 'invalid_field');
  assert.equal(validateProfile(null).ok, false);
  assert.equal(validateProfile(base).ok, true);
});
