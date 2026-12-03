/**
 * NutriPlan engine: pure functions, no I/O.
 *
 * It returns language-neutral data (numbers + translation keys). The browser
 * translates the keys, so adding a language never touches this file.
 *
 * This is general nutrition education, not medical advice.
 */

export const ACTIVITY_FACTORS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very: 1.9,
};

const SEXES = ['male', 'female'];
const GOALS = ['lose', 'maintain', 'gain'];
const DIETS = ['standard', 'vegetarian', 'vegan'];

/* Safety limits */
const MIN_KCAL = { male: 1500, female: 1200 };
const MAX_DEFICIT_KCAL = 550; // roughly 0.5 kg / week
const SURPLUS_KCAL = 300; // roughly 0.25-0.3 kg / week
const KCAL_PER_KG = 7700;

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export function validateProfile(input) {
  const errors = [];
  const p = input && typeof input === 'object' ? input : {};

  const age = Number(p.age);
  const heightCm = Number(p.heightCm);
  const weightKg = Number(p.weightKg);

  if (!Number.isFinite(age) || !Number.isInteger(age)) errors.push({ field: 'age', code: 'age_range' });
  else if (age < 18) errors.push({ field: 'age', code: 'age_under_18' });
  else if (age > 80) errors.push({ field: 'age', code: 'age_range' });

  if (!Number.isFinite(heightCm) || heightCm < 120 || heightCm > 230)
    errors.push({ field: 'heightCm', code: 'height_range' });

  if (!Number.isFinite(weightKg) || weightKg < 30 || weightKg > 300)
    errors.push({ field: 'weightKg', code: 'weight_range' });

  if (!SEXES.includes(p.sex)) errors.push({ field: 'sex', code: 'invalid_field' });
  if (!(p.activity in ACTIVITY_FACTORS)) errors.push({ field: 'activity', code: 'invalid_field' });
  if (!GOALS.includes(p.goal)) errors.push({ field: 'goal', code: 'invalid_field' });
  if (!DIETS.includes(p.diet)) errors.push({ field: 'diet', code: 'invalid_field' });
  if (typeof p.wake !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(p.wake))
    errors.push({ field: 'wake', code: 'invalid_wake' });

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    value: {
      sex: p.sex,
      age,
      heightCm: Math.round(heightCm * 10) / 10,
      weightKg: Math.round(weightKg * 10) / 10,
      activity: p.activity,
      goal: p.goal,
      diet: p.diet,
      wake: p.wake,
      snack: p.snack === true,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Core calculations                                                   */
/* ------------------------------------------------------------------ */

/** Mifflin-St Jeor equation (kcal/day). */
export function bmr({ sex, age, heightCm, weightKg }) {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

export function bmi({ heightCm, weightKg }) {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

export function bmiCategory(value) {
  if (value < 18.5) return 'under';
  if (value < 25) return 'normal';
  if (value < 30) return 'over';
  return 'obese';
}

const round = (n, step = 1) => Math.round(n / step) * step;
const round1 = (n) => Math.round(n * 10) / 10;

/** Weight used for protein maths: for BMI >= 30 use a blend of actual and BMI-25 weight. */
function proteinReferenceWeight({ heightCm, weightKg }) {
  const m = heightCm / 100;
  const ideal = 25 * m * m;
  return weightKg >= ideal * 1.2 ? (weightKg + ideal) / 2 : weightKg;
}

/* ------------------------------------------------------------------ */
/* Time helpers                                                        */
/* ------------------------------------------------------------------ */

function addMinutes(hhmm, minutes) {
  const [h, m] = hhmm.split(':').map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Food groups                                                         */
/* ------------------------------------------------------------------ */

const FOODS = {
  eggs: { group: 'protein', diets: ['standard', 'vegetarian'] },
  chicken: { group: 'protein', diets: ['standard'] },
  fish: { group: 'protein', diets: ['standard'] },
  beef: { group: 'protein', diets: ['standard'] },
  yogurt: { group: 'protein', diets: ['standard', 'vegetarian'] },
  cheese: { group: 'protein', diets: ['standard', 'vegetarian'] },
  lentils: { group: 'protein', diets: ['standard', 'vegetarian', 'vegan'] },
  chickpeas: { group: 'protein', diets: ['standard', 'vegetarian', 'vegan'] },
  beans: { group: 'protein', diets: ['standard', 'vegetarian', 'vegan'] },
  tofu: { group: 'protein', diets: ['standard', 'vegetarian', 'vegan'] },
  oats: { group: 'carb', diets: DIETS },
  bread: { group: 'carb', diets: DIETS },
  rice: { group: 'carb', diets: DIETS },
  bulgur: { group: 'carb', diets: DIETS },
  potato: { group: 'carb', diets: DIETS },
  pasta: { group: 'carb', diets: DIETS },
  fruit: { group: 'veg', diets: DIETS },
  vegetables: { group: 'veg', diets: DIETS },
  salad: { group: 'veg', diets: DIETS },
  olive_oil: { group: 'fat', diets: DIETS },
  nuts: { group: 'fat', diets: DIETS },
  avocado: { group: 'fat', diets: DIETS },
  tahini: { group: 'fat', diets: DIETS },
  seeds: { group: 'fat', diets: DIETS },
};

const MEAL_FOODS = {
  breakfast: ['eggs', 'yogurt', 'cheese', 'beans', 'tofu', 'oats', 'bread', 'fruit', 'vegetables', 'nuts', 'olive_oil', 'avocado', 'seeds'],
  lunch: ['chicken', 'fish', 'beef', 'eggs', 'lentils', 'chickpeas', 'beans', 'tofu', 'rice', 'bulgur', 'potato', 'pasta', 'bread', 'vegetables', 'salad', 'olive_oil', 'tahini', 'avocado'],
  snack: ['yogurt', 'cheese', 'nuts', 'seeds', 'fruit', 'vegetables'],
  dinner: ['fish', 'chicken', 'eggs', 'lentils', 'chickpeas', 'tofu', 'beans', 'yogurt', 'bulgur', 'potato', 'rice', 'bread', 'vegetables', 'salad', 'olive_oil', 'tahini', 'avocado'],
};

function foodGroupsFor(mealId, diet) {
  const groups = { protein: [], carb: [], veg: [], fat: [] };
  for (const id of MEAL_FOODS[mealId]) {
    const f = FOODS[id];
    if (f.diets.includes(diet)) groups[f.group].push(id);
  }
  return Object.fromEntries(Object.entries(groups).filter(([, list]) => list.length));
}

/* ------------------------------------------------------------------ */
/* Meal tips (translation keys)                                        */
/* ------------------------------------------------------------------ */

const MEAL_TIPS = {
  breakfast: ['tip.b_protein', 'tip.b_fiber', 'tip.b_water'],
  lunch: ['tip.l_plate', 'tip.l_slow', 'tip.l_fat'],
  snack: ['tip.s_light', 'tip.s_protein'],
  dinner: ['tip.d_early', 'tip.d_light', 'tip.d_veg'],
};

const GOAL_TIP = { lose: 'tip.g_lose', gain: 'tip.g_gain', maintain: 'tip.g_keep' };

/* ------------------------------------------------------------------ */
/* Vitamins: general timing rules                                      */
/* ------------------------------------------------------------------ */
/*
 * Timing rules used (general guidance):
 *  - Fat-soluble vitamins (A, D, E, K) and omega-3: take with a meal that contains fat.
 *  - B vitamins: morning, with food (some people feel energised and sleep worse at night).
 *  - Iron: between meals with a vitamin C food; keep >= 2 h from coffee, tea, dairy, calcium.
 *  - Calcium: small amounts with a meal, away from iron.
 *  - Magnesium: evening.
 * No doses are given on purpose: the right dose depends on blood tests and a clinician.
 */

const VITAMINS = [
  { id: 'multivitamin', slot: 'breakfast' },
  { id: 'b12', slot: 'breakfast' },
  { id: 'vitc', slot: 'breakfast' },
  { id: 'vitd', slot: 'lunch' },
  { id: 'omega3', slot: 'lunch' },
  { id: 'zinc', slot: 'lunch' },
  { id: 'iron', slot: 'afternoon' },
  { id: 'calcium', slot: 'dinner' },
  { id: 'magnesium', slot: 'bed' },
];

function vitaminPriority(id, diet) {
  if (id === 'b12') return diet === 'vegan' ? 'recommended' : diet === 'vegetarian' ? 'check' : 'optional';
  if (id === 'omega3') return diet === 'vegan' ? 'check' : 'optional';
  if (id === 'vitd') return 'check';
  if (id === 'iron' || id === 'zinc' || id === 'calcium') return 'ifTested';
  return 'optional';
}

/* ------------------------------------------------------------------ */
/* Build the plan                                                      */
/* ------------------------------------------------------------------ */

export function buildPlan(profile) {
  const warnings = [];
  const BMI = bmi(profile);
  const cat = bmiCategory(BMI);

  const BMR = bmr(profile);
  const TDEE = BMR * ACTIVITY_FACTORS[profile.activity];

  let goal = profile.goal;
  if (cat === 'under') {
    if (goal === 'lose') {
      goal = 'maintain';
      warnings.push('underweight_no_loss');
    } else {
      warnings.push('underweight_consult');
    }
  }
  if (BMI >= 35) warnings.push('obesity_see_doctor');

  let target = TDEE;
  if (goal === 'lose') target = TDEE - Math.min(TDEE * 0.2, MAX_DEFICIT_KCAL);
  if (goal === 'gain') target = TDEE + SURPLUS_KCAL;

  const floor = MIN_KCAL[profile.sex];
  if (target < floor) {
    target = floor;
    warnings.push('floor_applied');
  }
  target = round(target, 10);

  // Macros
  const refW = proteinReferenceWeight(profile);
  const activeEnough = ['moderate', 'active', 'very'].includes(profile.activity);
  const gPerKg = goal === 'maintain' ? (activeEnough ? 1.4 : 1.2) : 1.6;
  let proteinG = refW * gPerKg;
  proteinG = Math.min(proteinG, (target * 0.35) / 4); // never above 35% of calories
  const fatG = (target * 0.27) / 9;
  const carbsG = Math.max(0, (target - proteinG * 4 - fatG * 9) / 4);

  // Water: ~32 ml/kg, plus extra for very active people
  let waterL = (profile.weightKg * 32) / 1000 + (activeEnough ? 0.5 : 0);
  waterL = Math.min(Math.max(waterL, 1.5), 4);

  const weeklyChangeKg = ((target - TDEE) * 7) / KCAL_PER_KG;

  // Meals
  const shares = profile.snack
    ? { breakfast: 0.25, lunch: 0.33, snack: 0.1, dinner: 0.32 }
    : { breakfast: 0.28, lunch: 0.38, dinner: 0.34 };
  const offsets = { breakfast: 60, lunch: 300, snack: 540, dinner: 720 };

  const meals = Object.entries(shares).map(([id, share]) => {
    const tips = [...MEAL_TIPS[id]];
    if (id === 'lunch' || id === 'dinner') tips.push(GOAL_TIP[goal]);
    return {
      id,
      time: addMinutes(profile.wake, offsets[id]),
      kcal: round(target * share, 5),
      proteinG: Math.round(proteinG * share),
      carbsG: Math.round(carbsG * share),
      fatG: Math.round(fatG * share),
      foods: foodGroupsFor(id, profile.diet),
      tips,
    };
  });

  // Vitamins
  const slotTimes = {
    breakfast: addMinutes(profile.wake, offsets.breakfast),
    lunch: addMinutes(profile.wake, offsets.lunch),
    afternoon: addMinutes(profile.wake, 480),
    dinner: addMinutes(profile.wake, offsets.dinner),
    bed: addMinutes(profile.wake, 16 * 60),
  };
  const vitamins = VITAMINS.map((v) => ({
    id: v.id,
    slot: v.slot,
    time: slotTimes[v.slot],
    priority: vitaminPriority(v.id, profile.diet),
  }));

  return {
    goalApplied: goal,
    metrics: {
      bmi: round1(BMI),
      bmiCategory: cat,
      bmr: Math.round(BMR),
      tdee: Math.round(TDEE),
      targetKcal: target,
      proteinG: Math.round(proteinG),
      carbsG: Math.round(carbsG),
      fatG: Math.round(fatG),
      waterL: round1(waterL),
      weeklyChangeKg: round1(weeklyChangeKg),
    },
    warnings,
    meals,
    vitamins,
  };
}
