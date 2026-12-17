import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, get, nowIso, run, uid } from "./db";
import { hashPassword } from "./auth";

/* -------------------------------------------------------------------------- */
/* Food reference (per 100 g)                                                */
/* -------------------------------------------------------------------------- */
type Food = { en: string; ar: string; kcal: number; p: number; c: number; f: number };

const FOOD: Record<string, Food> = {
  chicken: { en: "Grilled chicken breast", ar: "صدر دجاج مشوي", kcal: 165, p: 31, c: 0, f: 3.6 },
  rice: { en: "Cooked white rice", ar: "أرز أبيض مطبوخ", kcal: 130, p: 2.7, c: 28, f: 0.3 },
  riceBrown: { en: "Cooked brown rice", ar: "أرز بني مطبوخ", kcal: 123, p: 2.7, c: 26, f: 1 },
  veg: { en: "Mixed vegetables", ar: "خضار مشكلة", kcal: 45, p: 2.5, c: 8, f: 0.4 },
  salad: { en: "Green salad with olive oil", ar: "سلطة خضراء بزيت الزيتون", kcal: 95, p: 1.5, c: 5, f: 8 },
  oats: { en: "Rolled oats", ar: "شوفان", kcal: 389, p: 16.9, c: 66, f: 6.9 },
  greekYogurt: { en: "Greek yogurt", ar: "زبادي يوناني", kcal: 59, p: 10, c: 3.6, f: 0.4 },
  banana: { en: "Banana", ar: "موز", kcal: 89, p: 1.1, c: 22.8, f: 0.3 },
  berries: { en: "Mixed berries", ar: "توت مشكل", kcal: 52, p: 0.7, c: 12, f: 0.3 },
  eggs: { en: "Whole eggs", ar: "بيض كامل", kcal: 143, p: 12.6, c: 0.7, f: 9.5 },
  eggWhite: { en: "Egg whites", ar: "بياض بيض", kcal: 52, p: 11, c: 0.7, f: 0.2 },
  bread: { en: "Whole wheat toast", ar: "توست قمح كامل", kcal: 247, p: 13, c: 41, f: 3.4 },
  oliveOil: { en: "Olive oil", ar: "زيت زيتون", kcal: 884, p: 0, c: 0, f: 100 },
  salmon: { en: "Baked salmon", ar: "سلمون مشوي", kcal: 208, p: 20, c: 0, f: 13 },
  tuna: { en: "Tuna in water", ar: "تونة بالماء", kcal: 132, p: 28, c: 0, f: 1 },
  beef: { en: "Lean beef steak", ar: "لحم بقري خالٍ من الدهن", kcal: 250, p: 26, c: 0, f: 15 },
  turkey: { en: "Sliced turkey breast", ar: "شرائح صدر ديك رومي", kcal: 135, p: 30, c: 0, f: 1 },
  sweetPotato: { en: "Sweet potato", ar: "بطاطا حلوة", kcal: 86, p: 1.6, c: 20, f: 0.1 },
  potato: { en: "Boiled potato", ar: "بطاطس مسلوقة", kcal: 87, p: 2, c: 20, f: 0.1 },
  pasta: { en: "Cooked pasta", ar: "معكرونة مطبوخة", kcal: 158, p: 5.8, c: 31, f: 0.9 },
  lentils: { en: "Cooked lentils", ar: "عدس مطبوخ", kcal: 116, p: 9, c: 20, f: 0.4 },
  chickpeas: { en: "Chickpeas", ar: "حمص", kcal: 164, p: 8.9, c: 27, f: 2.6 },
  cottage: { en: "Cottage cheese", ar: "جبن قريش", kcal: 98, p: 11, c: 3.4, f: 4.3 },
  almonds: { en: "Almonds", ar: "لوز", kcal: 579, p: 21, c: 22, f: 50 },
  avocado: { en: "Avocado", ar: "أفوكادو", kcal: 160, p: 2, c: 9, f: 15 },
  whey: { en: "Whey protein", ar: "بروتين واي", kcal: 400, p: 80, c: 8, f: 5 },
  tofu: { en: "Grilled tofu", ar: "توفو مشوي", kcal: 144, p: 15, c: 3, f: 9 },
  hummus: { en: "Hummus", ar: "متبل حمص", kcal: 166, p: 7.9, c: 14, f: 9.6 },
  peanutButter: { en: "Peanut butter", ar: "زبدة الفول السوداني", kcal: 588, p: 25, c: 20, f: 50 },
  basmati: { en: "Cooked basmati rice", ar: "أرز بسمتي مطبوخ", kcal: 121, p: 3.5, c: 25, f: 0.4 },
};

function item(foodKey: string, grams: number) {
  const food = FOOD[foodKey];
  const factor = grams / 100;
  return {
    name_en: food.en,
    name_ar: food.ar,
    grams,
    calories: Math.round(food.kcal * factor),
    protein_g: Math.round(food.p * factor * 10) / 10,
    carbs_g: Math.round(food.c * factor * 10) / 10,
    fat_g: Math.round(food.f * factor * 10) / 10,
  };
}

/* -------------------------------------------------------------------------- */
/* Workout templates                                                          */
/* -------------------------------------------------------------------------- */
type ExerciseSeed = { en: string; ar: string; sets: number; reps: string; rest: number; equipment?: string };
type Session = {
  titleEn: string;
  titleAr: string;
  focusEn: string;
  focusAr: string;
  exercises: ExerciseSeed[];
};

const demo = (name: string) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(name + " exercise form")}`;

const L1_SESSIONS: Session[] = [
  {
    titleEn: "Full body A",
    titleAr: "الجسم الكامل أ",
    focusEn: "Squat · Push · Pull",
    focusAr: "سكوات · دفع · سحب",
    exercises: [
      { en: "Goblet Squat", ar: "سكوات بالدمبل", sets: 3, reps: "10-12", rest: 75 },
      { en: "Incline Push-up", ar: "ضغط مائل", sets: 3, reps: "8-12", rest: 60 },
      { en: "Dumbbell Row", ar: "تجديف بالدمبل", sets: 3, reps: "10-12", rest: 60 },
      { en: "Glute Bridge", ar: "جسر المؤخرة", sets: 3, reps: "12-15", rest: 45 },
      { en: "Plank", ar: "بلانك", sets: 3, reps: "30-45s", rest: 45 },
    ],
  },
  {
    titleEn: "Full body B",
    titleAr: "الجسم الكامل ب",
    focusEn: "Hinge · Press · Core",
    focusAr: "مفصلة · دفع · وسط",
    exercises: [
      { en: "Romanian Deadlift (dumbbell)", ar: "رفعة رومانية بالدمبل", sets: 3, reps: "10-12", rest: 75 },
      { en: "Dumbbell Shoulder Press", ar: "ضغط كتف بالدمبل", sets: 3, reps: "8-12", rest: 60 },
      { en: "Walking Lunge", ar: "طعنات مشي", sets: 3, reps: "10/leg", rest: 60 },
      { en: "Lat Pulldown", ar: "سحب علوي", sets: 3, reps: "10-12", rest: 60 },
      { en: "Dead Bug", ar: "ديد بج", sets: 3, reps: "10/side", rest: 45 },
    ],
  },
  {
    titleEn: "Full body C",
    titleAr: "الجسم الكامل ج",
    focusEn: "Conditioning · Full body",
    focusAr: "لياقة · جسم كامل",
    exercises: [
      { en: "Bodyweight Squat", ar: "سكوات بوزن الجسم", sets: 3, reps: "15-20", rest: 45 },
      { en: "Dumbbell Bench Press", ar: "بنش بالدمبل", sets: 3, reps: "10-12", rest: 75 },
      { en: "Seated Cable Row", ar: "تجديف أرضي", sets: 3, reps: "10-12", rest: 60 },
      { en: "Step-up", ar: "صعود على درجة", sets: 3, reps: "10/leg", rest: 60 },
      { en: "Farmer Carry", ar: "حمل المزارع", sets: 3, reps: "30m", rest: 60 },
    ],
  },
];

const L2_SESSIONS: Session[] = [
  {
    titleEn: "Upper body",
    titleAr: "الجزء العلوي",
    focusEn: "Chest · Back · Shoulders",
    focusAr: "صدر · ظهر · كتف",
    exercises: [
      { en: "Barbell Bench Press", ar: "بنش بالبار", sets: 4, reps: "6-8", rest: 120 },
      { en: "Bent-over Row", ar: "تجديف منحني", sets: 4, reps: "8-10", rest: 90 },
      { en: "Lat Pulldown", ar: "سحب علوي", sets: 3, reps: "10-12", rest: 75 },
      { en: "Dumbbell Shoulder Press", ar: "ضغط كتف بالدمبل", sets: 3, reps: "8-10", rest: 75 },
      { en: "Cable Chest Fly", ar: "تفريغ صدر بالكابل", sets: 3, reps: "12-15", rest: 60 },
      { en: "Face Pull", ar: "سحب للوجه", sets: 3, reps: "15", rest: 45 },
    ],
  },
  {
    titleEn: "Lower body",
    titleAr: "الجزء السفلي",
    focusEn: "Quads · Hamstrings · Glutes",
    focusAr: "فخذ أمامي · خلفي · مؤخرة",
    exercises: [
      { en: "Back Squat", ar: "سكوات خلفي", sets: 4, reps: "6-8", rest: 150 },
      { en: "Romanian Deadlift", ar: "رفعة رومانية", sets: 4, reps: "8-10", rest: 120 },
      { en: "Leg Press", ar: "دفع أرجل", sets: 3, reps: "12-15", rest: 90 },
      { en: "Leg Curl", ar: "ثني أرجل", sets: 3, reps: "12-15", rest: 60 },
      { en: "Standing Calf Raise", ar: "رفع سمانة واقفًا", sets: 4, reps: "15-20", rest: 45 },
      { en: "Hanging Knee Raise", ar: "رفع ركب معلقًا", sets: 3, reps: "12-15", rest: 60 },
    ],
  },
  {
    titleEn: "Upper body volume",
    titleAr: "الجزء العلوي (حجم)",
    focusEn: "Hypertrophy · Arms",
    focusAr: "بناء عضل · ذراعين",
    exercises: [
      { en: "Incline Dumbbell Press", ar: "بنش مائل بالدمبل", sets: 4, reps: "8-10", rest: 90 },
      { en: "Pull-up", ar: "عقلة", sets: 4, reps: "6-10", rest: 120 },
      { en: "Seated Cable Row", ar: "تجديف أرضي", sets: 3, reps: "10-12", rest: 75 },
      { en: "Lateral Raise", ar: "رفعة جانبية", sets: 4, reps: "12-15", rest: 45 },
      { en: "Biceps Curl", ar: "مرجحة بايسبس", sets: 3, reps: "10-12", rest: 60 },
      { en: "Triceps Rope Pushdown", ar: "بوش داون حبل", sets: 3, reps: "12-15", rest: 60 },
    ],
  },
  {
    titleEn: "Lower body power",
    titleAr: "الجزء السفلي (قوة)",
    focusEn: "Power · Posterior chain",
    focusAr: "قوة · السلسلة الخلفية",
    exercises: [
      { en: "Trap-bar Deadlift", ar: "رفعة أرضية بالبار السداسي", sets: 4, reps: "5-6", rest: 180 },
      { en: "Bulgarian Split Squat", ar: "سكوات بلغاري", sets: 3, reps: "8-10/leg", rest: 90 },
      { en: "Hip Thrust", ar: "دفع الحوض", sets: 4, reps: "10-12", rest: 90 },
      { en: "Leg Extension", ar: "تمديد أرجل", sets: 3, reps: "12-15", rest: 60 },
      { en: "Standing Calf Raise", ar: "رفع سمانة واقفًا", sets: 4, reps: "15-20", rest: 45 },
      { en: "Cable Crunch", ar: "كرنش بالكابل", sets: 3, reps: "12-15", rest: 45 },
    ],
  },
];

const L3_SESSIONS: Session[] = [
  {
    titleEn: "Push day",
    titleAr: "يوم الدفع",
    focusEn: "Chest · Shoulders · Triceps",
    focusAr: "صدر · كتف · ترايسبس",
    exercises: [
      { en: "Barbell Bench Press", ar: "بنش بالبار", sets: 5, reps: "4-6", rest: 180 },
      { en: "Incline Dumbbell Press", ar: "بنش مائل بالدمبل", sets: 4, reps: "6-8", rest: 120 },
      { en: "Overhead Press", ar: "ضغط كتف واقفًا", sets: 4, reps: "5-6", rest: 150 },
      { en: "Cable Lateral Raise", ar: "رفعة جانبية بالكابل", sets: 4, reps: "12-15", rest: 45 },
      { en: "Chest Dip", ar: "غطس صدر", sets: 3, reps: "8-12", rest: 90 },
      { en: "Overhead Triceps Extension", ar: "تمديد ترايسبس", sets: 3, reps: "10-12", rest: 60 },
    ],
  },
  {
    titleEn: "Pull day",
    titleAr: "يوم السحب",
    focusEn: "Back · Rear delts · Biceps",
    focusAr: "ظهر · كتف خلفي · بايسبس",
    exercises: [
      { en: "Deadlift", ar: "رفعة أرضية", sets: 5, reps: "3-5", rest: 240 },
      { en: "Weighted Pull-up", ar: "عقلة بوزن", sets: 4, reps: "5-8", rest: 150 },
      { en: "Pendlay Row", ar: "تجديف بندلاي", sets: 4, reps: "6-8", rest: 120 },
      { en: "Chest-supported Row", ar: "تجديف بدعم الصدر", sets: 3, reps: "10-12", rest: 90 },
      { en: "Face Pull", ar: "سحب للوجه", sets: 4, reps: "15", rest: 45 },
      { en: "Hammer Curl", ar: "هامر كيرل", sets: 3, reps: "10-12", rest: 60 },
    ],
  },
  {
    titleEn: "Leg day",
    titleAr: "يوم الأرجل",
    focusEn: "Quads · Glutes · Calves",
    focusAr: "فخذ · مؤخرة · سمانة",
    exercises: [
      { en: "Front Squat", ar: "سكوات أمامي", sets: 5, reps: "4-6", rest: 180 },
      { en: "Romanian Deadlift", ar: "رفعة رومانية", sets: 4, reps: "8-10", rest: 120 },
      { en: "Leg Press", ar: "دفع أرجل", sets: 4, reps: "10-12", rest: 90 },
      { en: "Leg Extension", ar: "تمديد أرجل", sets: 3, reps: "12-15", rest: 60 },
      { en: "Seated Calf Raise", ar: "رفع سمانة جالسًا", sets: 5, reps: "15-20", rest: 45 },
      { en: "Hanging Leg Raise", ar: "رفع أرجل معلقًا", sets: 3, reps: "12-15", rest: 60 },
    ],
  },
  {
    titleEn: "Upper hypertrophy",
    titleAr: "علوي (تضخيم)",
    focusEn: "Volume · Arms",
    focusAr: "حجم · ذراعين",
    exercises: [
      { en: "Weighted Dip", ar: "غطس بوزن", sets: 4, reps: "6-8", rest: 120 },
      { en: "T-bar Row", ar: "تجديف تي بار", sets: 4, reps: "8-10", rest: 120 },
      { en: "Arnold Press", ar: "ضغط أرنولد", sets: 3, reps: "10-12", rest: 75 },
      { en: "Cable Fly", ar: "تفريغ صدر بالكابل", sets: 3, reps: "12-15", rest: 60 },
      { en: "Preacher Curl", ar: "بايسبس بريتشر", sets: 3, reps: "10-12", rest: 60 },
      { en: "Skull Crusher", ar: "سكل كراشر", sets: 3, reps: "10-12", rest: 60 },
    ],
  },
  {
    titleEn: "Posterior chain & core",
    titleAr: "السلسلة الخلفية والوسط",
    focusEn: "Hinge · Core · Conditioning",
    focusAr: "مفصلة · وسط · لياقة",
    exercises: [
      { en: "Hip Thrust", ar: "دفع الحوض", sets: 4, reps: "8-10", rest: 120 },
      { en: "Good Morning", ar: "جود مورنينج", sets: 3, reps: "10-12", rest: 90 },
      { en: "Walking Lunge", ar: "طعنات مشي", sets: 3, reps: "12/leg", rest: 75 },
      { en: "Cable Crunch", ar: "كرنش بالكابل", sets: 4, reps: "12-15", rest: 45 },
      { en: "Ab Wheel Rollout", ar: "عجلة البطن", sets: 3, reps: "8-12", rest: 60 },
      { en: "Farmer Carry", ar: "حمل المزارع", sets: 3, reps: "40m", rest: 90 },
    ],
  },
];

const REST: Session = {
  titleEn: "Rest & mobility",
  titleAr: "راحة وحركة",
  focusEn: "Recovery",
  focusAr: "استشفاء",
  exercises: [],
};

function scheduleFor(levelCode: string, day: number) {
  const dow = ((day - 1) % 7) + 1; // 1..7
  if (levelCode === "L1") {
    const map: Record<number, number> = { 1: 0, 3: 1, 5: 2 };
    const idx = map[dow];
    return idx === undefined ? null : L1_SESSIONS[idx];
  }
  if (levelCode === "L2") {
    const map: Record<number, number> = { 1: 0, 2: 1, 4: 2, 6: 3 };
    const idx = map[dow];
    return idx === undefined ? null : L2_SESSIONS[idx];
  }
  const map: Record<number, number> = { 1: 0, 2: 1, 3: 2, 5: 3, 6: 4 };
  const idx = map[dow];
  return idx === undefined ? null : L3_SESSIONS[idx];
}

/* -------------------------------------------------------------------------- */
/* Nutrition templates                                                        */
/* -------------------------------------------------------------------------- */
type MealSeed = { slot: "breakfast" | "lunch" | "dinner" | "snack"; en: string; ar: string; items: Array<[string, number]> };

const L1_MEALS: MealSeed[][] = [
  [
    { slot: "breakfast", en: "Oats with banana & yogurt", ar: "شوفان بالموز والزبادي", items: [["oats", 60], ["greekYogurt", 150], ["banana", 100]] },
    { slot: "lunch", en: "Chicken, rice & vegetables", ar: "دجاج وأرز وخضار", items: [["chicken", 150], ["rice", 150], ["veg", 150]] },
    { slot: "dinner", en: "Eggs with toast & salad", ar: "بيض مع توست وسلطة", items: [["eggs", 120], ["bread", 60], ["salad", 120]] },
    { slot: "snack", en: "Cottage cheese & almonds", ar: "جبن قريش ولوز", items: [["cottage", 150], ["almonds", 15]] },
  ],
  [
    { slot: "breakfast", en: "Egg white omelette & toast", ar: "أومليت بياض بيض وتوست", items: [["eggWhite", 200], ["bread", 60], ["avocado", 40]] },
    { slot: "lunch", en: "Tuna, potato & salad", ar: "تونة وبطاطس وسلطة", items: [["tuna", 140], ["potato", 200], ["salad", 120]] },
    { slot: "dinner", en: "Beef with rice & vegetables", ar: "لحم بقري وأرز وخضار", items: [["beef", 130], ["rice", 130], ["veg", 150]] },
    { slot: "snack", en: "Greek yogurt & berries", ar: "زبادي يوناني وتوت", items: [["greekYogurt", 170], ["berries", 80]] },
  ],
  [
    { slot: "breakfast", en: "Yogurt bowl with oats", ar: "طبق زبادي بالشوفان", items: [["greekYogurt", 200], ["oats", 45], ["berries", 60]] },
    { slot: "lunch", en: "Chicken wrap & salad", ar: "راب دجاج وسلطة", items: [["chicken", 140], ["bread", 70], ["salad", 120]] },
    { slot: "dinner", en: "Lentils with rice & vegetables", ar: "عدس مع أرز وخضار", items: [["lentils", 200], ["rice", 120], ["veg", 150]] },
    { slot: "snack", en: "Whey shake & banana", ar: "مخفوق واي وموز", items: [["whey", 30], ["banana", 120]] },
  ],
];

const L2_MEALS: MealSeed[][] = [
  [
    { slot: "breakfast", en: "Oats, whey & peanut butter", ar: "شوفان وواي وزبدة فول سوداني", items: [["oats", 70], ["whey", 30], ["peanutButter", 15], ["banana", 100]] },
    { slot: "lunch", en: "Chicken, basmati & vegetables", ar: "دجاج وأرز بسمتي وخضار", items: [["chicken", 180], ["basmati", 180], ["veg", 150]] },
    { slot: "dinner", en: "Salmon, sweet potato & salad", ar: "سلمون وبطاطا حلوة وسلطة", items: [["salmon", 160], ["sweetPotato", 200], ["salad", 120]] },
    { slot: "snack", en: "Greek yogurt, almonds & berries", ar: "زبادي ولوز وتوت", items: [["greekYogurt", 200], ["almonds", 20], ["berries", 80]] },
  ],
  [
    { slot: "breakfast", en: "Eggs, toast & avocado", ar: "بيض وتوست وأفوكادو", items: [["eggs", 150], ["bread", 70], ["avocado", 60]] },
    { slot: "lunch", en: "Beef, rice & salad", ar: "لحم وأرز وسلطة", items: [["beef", 170], ["rice", 180], ["salad", 130]] },
    { slot: "dinner", en: "Turkey pasta with vegetables", ar: "معكرونة ديك رومي وخضار", items: [["turkey", 160], ["pasta", 180], ["veg", 150], ["oliveOil", 8]] },
    { slot: "snack", en: "Cottage cheese & banana", ar: "جبن قريش وموز", items: [["cottage", 180], ["banana", 120]] },
  ],
  [
    { slot: "breakfast", en: "Protein pancakes & berries", ar: "بان كيك بروتين وتوت", items: [["oats", 60], ["eggWhite", 150], ["whey", 25], ["berries", 80]] },
    { slot: "lunch", en: "Chicken, potato & vegetables", ar: "دجاج وبطاطس وخضار", items: [["chicken", 180], ["potato", 220], ["veg", 150], ["oliveOil", 8]] },
    { slot: "dinner", en: "Tuna, brown rice & salad", ar: "تونة وأرز بني وسلطة", items: [["tuna", 160], ["riceBrown", 170], ["salad", 130]] },
    { slot: "snack", en: "Hummus with vegetables", ar: "حمص متبل مع خضار", items: [["hummus", 100], ["veg", 150]] },
  ],
];

const L3_MEALS: MealSeed[][] = [
  [
    { slot: "breakfast", en: "Oats, whey & banana bowl", ar: "طبق شوفان وواي وموز", items: [["oats", 80], ["whey", 35], ["banana", 120], ["peanutButter", 15]] },
    { slot: "lunch", en: "Chicken, basmati & vegetables", ar: "دجاج وأرز بسمتي وخضار", items: [["chicken", 200], ["basmati", 200], ["veg", 150], ["oliveOil", 10]] },
    { slot: "dinner", en: "Salmon, sweet potato & salad", ar: "سلمون وبطاطا حلوة وسلطة", items: [["salmon", 180], ["sweetPotato", 220], ["salad", 130]] },
    { slot: "snack", en: "Greek yogurt, almonds & berries", ar: "زبادي ولوز وتوت", items: [["greekYogurt", 220], ["almonds", 25], ["berries", 100]] },
  ],
  [
    { slot: "breakfast", en: "Eggs, toast & avocado", ar: "بيض وتوست وأفوكادو", items: [["eggs", 180], ["bread", 80], ["avocado", 70]] },
    { slot: "lunch", en: "Beef, rice & salad", ar: "لحم وأرز وسلطة", items: [["beef", 190], ["rice", 200], ["salad", 130]] },
    { slot: "dinner", en: "Turkey pasta with vegetables", ar: "معكرونة ديك رومي وخضار", items: [["turkey", 180], ["pasta", 200], ["veg", 150], ["oliveOil", 10]] },
    { slot: "snack", en: "Cottage cheese, banana & almonds", ar: "جبن قريش وموز ولوز", items: [["cottage", 200], ["banana", 120], ["almonds", 20]] },
  ],
  [
    { slot: "breakfast", en: "Protein pancakes & berries", ar: "بان كيك بروتين وتوت", items: [["oats", 70], ["eggWhite", 180], ["whey", 30], ["berries", 100]] },
    { slot: "lunch", en: "Chicken, potato & vegetables", ar: "دجاج وبطاطس وخضار", items: [["chicken", 200], ["potato", 250], ["veg", 150], ["oliveOil", 10]] },
    { slot: "dinner", en: "Tuna, brown rice & salad", ar: "تونة وأرز بني وسلطة", items: [["tuna", 180], ["riceBrown", 190], ["salad", 130]] },
    { slot: "snack", en: "Hummus, chickpeas & vegetables", ar: "حمص ومتبل وخضار", items: [["hummus", 100], ["chickpeas", 100], ["veg", 150]] },
  ],
];

const LEVELS = [
  {
    code: "L1",
    nameEn: "Level 1 — Beginner",
    nameAr: "المستوى الأول — مبتدئ",
    descEn: "Three foundational full-body sessions per week, built around simple movement patterns.",
    descAr: "ثلاث حصص أساسية للجسم الكامل أسبوعيًا مبنية على أنماط حركية بسيطة.",
    weekly: 3,
    sessions: L1_SESSIONS,
    meals: L1_MEALS,
    calories: 1850,
    protein: 130,
    carbs: 190,
    fat: 55,
    price: 4900,
    titleEn: "N30",
    titleAr: "N30",
  },
  {
    code: "L2",
    nameEn: "Level 2 — Intermediate",
    nameAr: "المستوى الثاني — متوسط",
    descEn: "Four sessions per week on an upper/lower split with progressive overload targets.",
    descAr: "أربع حصص أسبوعيًا بتقسيم علوي/سفلي مع أهداف حمل متزايدة.",
    weekly: 4,
    sessions: L2_SESSIONS,
    meals: L2_MEALS,
    calories: 2150,
    protein: 150,
    carbs: 220,
    fat: 62,
    price: 7900,
    titleEn: "F30",
    titleAr: "F30",
  },
  {
    code: "L3",
    nameEn: "Level 3 — Advanced",
    nameAr: "المستوى الثالث — متقدم",
    descEn: "Five sessions per week on a push/pull/legs split with high-volume accessory work.",
    descAr: "خمس حصص أسبوعيًا بتقسيم دفع/سحب/أرجل مع عمل إضافي عالي الحجم.",
    weekly: 5,
    sessions: L3_SESSIONS,
    meals: L3_MEALS,
    calories: 2450,
    protein: 175,
    carbs: 250,
    fat: 70,
    price: 11900,
    titleEn: "X30",
    titleAr: "X30",
  },
];

function sumMeal(items: Array<[string, number]>) {
  const totals = { kcal: 0, p: 0, c: 0, f: 0 };
  for (const [key, grams] of items) {
    const food = FOOD[key];
    const factor = grams / 100;
    totals.kcal += food.kcal * factor;
    totals.p += food.p * factor;
    totals.c += food.c * factor;
    totals.f += food.f * factor;
  }
  return totals;
}

function seedPrograms() {
  const existing = get<{ n: number }>(`SELECT COUNT(*) AS n FROM fitness_levels`);
  if (existing && existing.n > 0) return;

  LEVELS.forEach((level, levelIndex) => {
    const levelId = uid("lvl");
    const now = nowIso();
    run(
      `INSERT INTO fitness_levels (id, code, name_en, name_ar, description_en, description_ar,
         weekly_training_days, sort_order, active, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,1,?,?)`,
      levelId,
      level.code,
      level.nameEn,
      level.nameAr,
      level.descEn,
      level.descAr,
      level.weekly,
      levelIndex + 1,
      now,
      now
    );

    run(
      `INSERT INTO challenges (id, level_id, title_en, title_ar, summary_en, summary_ar,
         duration_days, price_cents, currency, refund_threshold_pct, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,30,?,?,80,'open',?,?)`,
      uid("chl"),
      levelId,
      level.titleEn,
      level.titleAr,
      level.descEn,
      level.descAr,
      level.price,
      "USD",
      now,
      now
    );

    // Workout program
    const wpId = uid("wpg");
    run(
      `INSERT INTO workout_programs (id, level_id, name_en, name_ar, created_at, updated_at)
       VALUES (?,?,?,?,?,?)`,
      wpId,
      levelId,
      `${level.titleEn} training`,
      `برنامج ${level.titleAr} التدريبي`,
      now,
      now
    );
    for (let day = 1; day <= 30; day++) {
      const schedule = scheduleFor(level.code, day);
      const session = schedule ?? REST;
      const dayId = uid("wdy");
      run(
        `INSERT INTO workout_days (id, program_id, day_number, is_rest_day, title_en, title_ar,
           focus_en, focus_ar) VALUES (?,?,?,?,?,?,?,?)`,
        dayId,
        wpId,
        day,
        schedule ? 0 : 1,
        schedule ? `${session.titleEn} ${day}` : session.titleEn,
        schedule ? `${session.titleAr} ${day}` : session.titleAr,
        session.focusEn,
        session.focusAr
      );
      session.exercises.forEach((exercise, index) => {
        run(
          `INSERT INTO exercises (id, workout_day_id, name_en, name_ar, sets, reps, rest_seconds,
             video_url, instructions_en, instructions_ar, equipment, sort_order)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          uid("exr"),
          dayId,
          exercise.en,
          exercise.ar,
          exercise.sets,
          exercise.reps,
          exercise.rest,
          demo(exercise.en),
          `Controlled tempo, full range of motion. Stop 1-2 reps before failure.`,
          `بإيقاع متحكم ومدى حركة كامل. توقف قبل الإجهاد بتكرار أو اثنين.`,
          exercise.equipment ?? ( /dumbbell|goblet|arnold press|lateral raise|biceps curl|hammer curl/i.test(exercise.en) ? "dumbbells" : /barbell|deadlift|bench press|squat/i.test(exercise.en) && !/bodyweight/i.test(exercise.en) ? "barbell" : /cable|pulldown|leg press|machine/i.test(exercise.en) ? "machines" : /band/i.test(exercise.en) ? "bands" : "bodyweight"),
          index
        );
      });
    }

    // Nutrition program
    const npId = uid("npg");
    run(
      `INSERT INTO nutrition_programs (id, level_id, name_en, name_ar, base_calories,
         base_protein_g, base_carbs_g, base_fat_g, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      npId,
      levelId,
      `${level.titleEn} nutrition`,
      `برنامج ${level.titleAr} الغذائي`,
      level.calories,
      level.protein,
      level.carbs,
      level.fat,
      now,
      now
    );
    for (let day = 1; day <= 30; day++) {
      const variant = level.meals[(day - 1) % level.meals.length];
      const dayId = uid("ndy");
      const total = sumMeal(variant.flatMap((m) => m.items));
      run(
        `INSERT INTO nutrition_days (id, program_id, day_number, title_en, title_ar)
         VALUES (?,?,?,?,?)`,
        dayId,
        npId,
        day,
        `Day ${day} — ${Math.round(total.kcal)} kcal`,
        `اليوم ${day} — ${Math.round(total.kcal)} سعرة`
      );
      variant.forEach((meal, mealIndex) => {
        const mealId = uid("mel");
        run(
          `INSERT INTO meals (id, nutrition_day_id, slot, name_en, name_ar, sort_order)
           VALUES (?,?,?,?,?,?)`,
          mealId,
          dayId,
          meal.slot,
          meal.en,
          meal.ar,
          mealIndex
        );
        meal.items.forEach(([foodKey, grams], itemIndex) => {
          const computed = item(foodKey, grams);
          run(
            `INSERT INTO meal_items (id, meal_id, name_en, name_ar, grams, unit, calories,
               protein_g, carbs_g, fat_g, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
            uid("mit"),
            mealId,
            computed.name_en,
            computed.name_ar,
            computed.grams,
            "g",
            computed.calories,
            computed.protein_g,
            computed.carbs_g,
            computed.fat_g,
            itemIndex
          );
        });
      });
    }
  });

  const now = nowIso();
  run(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('water_target_ml', '3000', ?)`, now);
  run(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('activity_target_min', '30', ?)`, now);
  run(`INSERT INTO settings (key, value, updated_at) VALUES ('program_name', 'Ta7dy30', ?) ON CONFLICT(key) DO UPDATE SET value = 'Ta7dy30', updated_at = excluded.updated_at`, now);
}

function seedAdmin() {
  const existingAdmin = get<{ id: string }>(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`);
  if (existingAdmin) return;
  const email = process.env.ADMIN_EMAIL || "admin@ta7dy30.local";
  const password =
    process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString("base64url").replace(/[-_]/g, "x");
  const now = nowIso();
  const id = uid("usr");
  run(
    `INSERT INTO users (id, email, password_hash, role, locale, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    id,
    email.toLowerCase(),
    hashPassword(password),
    "admin",
    "ar",
    "active",
    now,
    now
  );
  run(
    `INSERT INTO user_profiles (user_id, full_name, preferred_locale, created_at, updated_at,
       assessment_completed_at) VALUES (?,?,?,?,?,?)`,
    id,
    "Program Admin",
    "ar",
    now,
    now,
    now
  );
  const file = path.join(DATA_DIR, "admin-credentials.txt");
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(
    file,
    `Ta7dy30 admin bootstrap credentials\nemail: ${email}\npassword: ${password}\nChange this password after signing in.\n`,
    { mode: 0o600 }
  );
  // eslint-disable-next-line no-console
  console.log(`[ta7dy30] admin account created: ${email} (password written to ${file})`);
}

let seeded = false;

export function ensureSeed() {
  if (seeded) return;
  seedPrograms();
  seedAdmin();
  seeded = true;
}
