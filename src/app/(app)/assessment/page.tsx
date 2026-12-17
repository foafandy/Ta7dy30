import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { get } from "@/lib/db";
import { AssessmentWizard } from "@/components/assessment-wizard";
import { Notice, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

type ProfileRow = {
  full_name: string;
  phone: string | null;
  age: number | null;
  gender: string | null;
  height_cm: number | null;
  current_weight_kg: number | null;
  target_weight_kg: number | null;
  fitness_goal: string | null;
  experience: string | null;
  activity_level: string | null;
  food_preferences: string | null;
  allergies: string | null;
  equipment: string | null;
  training_days: string | null;
};

export default async function AssessmentPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string }>;
}) {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);
  const { e } = await searchParams;
  const profile = get<ProfileRow>(`SELECT * FROM user_profiles WHERE user_id = ?`, user.id);

  const labels: Record<string, string> = {
    basics: t("ob.basics"),
    body: t("ob.body"),
    goal: t("ob.goal"),
    training: t("ob.training"),
    nutrition: t("ob.nutrition"),
    photos: t("ob.photos"),
    review: t("ob.review"),
    fullName: t("common.name"),
    phone: t("common.phone"),
    age: t("common.age"),
    gender: t("common.gender"),
    male: t("common.male"),
    female: t("common.female"),
    other: t("common.other"),
    height: t("ob.height"),
    currentWeight: t("ob.currentWeight"),
    targetWeight: t("ob.targetWeight"),
    weightNote: t("progress.notCriterion"),
    experience: t("ob.training"),
    activity: t("ob.activity"),
    equipment: t("ob.equipment"),
    trainingDays: t("ob.trainingDays"),
    foodPrefs: t("ob.foodPrefs"),
    allergies: t("ob.allergies"),
    foodPrefsHint:
      locale === "ar" ? "مثال: أحب الدجاج والأرز، لا أفضل السمك." : "e.g. I enjoy chicken and rice, not a fan of fish.",
    allergiesHint:
      locale === "ar" ? "مثال: حساسية من المكسرات، نباتي." : "e.g. nut allergy, vegetarian.",
    photosNote: t("ob.photos.note"),
    front: t("ob.front"),
    side: t("ob.side"),
    back: t("ob.back"),
    reviewNote: t("ob.reviewNote"),
    consent:
      locale === "ar"
        ? "أوافق على استخدام هذه البيانات لبناء برنامجي وتقييم التزامي داخل المنصة فقط."
        : "I agree that this data is used only to build my program and evaluate my adherence inside the platform.",
    backBtn: t("common.back"),
    next: t("common.continue"),
    finish: t("ob.finish"),
    step: t("ob.step"),
  };

  const goalOptions = [
    { value: "fat_loss", label: t("ob.goal.fat_loss") },
    { value: "muscle_gain", label: t("ob.goal.muscle_gain") },
    { value: "recomposition", label: t("ob.goal.recomposition") },
    { value: "general_fitness", label: t("ob.goal.general_fitness") },
  ];
  const experienceOptions = [
    { value: "beginner", label: t("ob.exp.beginner") },
    { value: "intermediate", label: t("ob.exp.intermediate") },
    { value: "advanced", label: t("ob.exp.advanced") },
  ];
  const activityOptions = [
    { value: "sedentary", label: t("ob.act.sedentary") },
    { value: "light", label: t("ob.act.light") },
    { value: "moderate", label: t("ob.act.moderate") },
    { value: "high", label: t("ob.act.high") },
    { value: "very_high", label: t("ob.act.very_high") },
  ];
  const equipmentOptions =
    locale === "ar"
      ? [
          { value: "bodyweight", label: "وزن الجسم فقط" },
          { value: "dumbbells", label: "دمبل" },
          { value: "barbell", label: "بار وأثقال" },
          { value: "bands", label: "أشرطة مقاومة" },
          { value: "machines", label: "أجهزة صالة" },
          { value: "cardio", label: "أجهزة كارديو" },
          { value: "full_gym", label: "صالة كاملة" },
        ]
      : [
          { value: "bodyweight", label: "Bodyweight only" },
          { value: "dumbbells", label: "Dumbbells" },
          { value: "barbell", label: "Barbell & plates" },
          { value: "bands", label: "Resistance bands" },
          { value: "machines", label: "Gym machines" },
          { value: "cardio", label: "Cardio equipment" },
          { value: "full_gym", label: "Full gym" },
        ];
  const weekdayOptions =
    locale === "ar"
      ? [
          ["sat", "السبت"],
          ["sun", "الأحد"],
          ["mon", "الاثنين"],
          ["tue", "الثلاثاء"],
          ["wed", "الأربعاء"],
          ["thu", "الخميس"],
          ["fri", "الجمعة"],
        ].map(([value, label]) => ({ value, label }))
      : [
          ["sat", "Sat"],
          ["sun", "Sun"],
          ["mon", "Mon"],
          ["tue", "Tue"],
          ["wed", "Wed"],
          ["thu", "Thu"],
          ["fri", "Fri"],
        ].map(([value, label]) => ({ value, label }));

  const errorCode = e ?? null;
  const errorMap: Record<string, string> = {
    name: t("common.name"),
    age: t("common.age"),
    height: t("ob.height"),
    weight: t("common.weight"),
    gender: t("common.gender"),
    goal: t("ob.goal"),
    experience: t("ob.training"),
    activity: t("ob.activity"),
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow={t("app.name")}
        title={t("ob.title")}
        sub={t("ob.sub")}
      />
      {errorCode ? (
        <div className="mb-4">
          <Notice tone="danger">
            {locale === "ar" ? "تحقق من القيمة: " : "Please check: "}
            {errorMap[errorCode] ?? t("common.error")}
          </Notice>
        </div>
      ) : null}
      <AssessmentWizard
        locale={locale}
        labels={labels}
        goals={goalOptions}
        experiences={experienceOptions}
        activities={activityOptions}
        equipment={equipmentOptions}
        weekdays={weekdayOptions}
        initial={{
          fullName: profile?.full_name ?? user.fullName ?? "",
          phone: profile?.phone ?? "",
          age: profile?.age ? String(profile.age) : "",
          gender: profile?.gender ?? "male",
          height: profile?.height_cm ? String(profile.height_cm) : "",
          weight: profile?.current_weight_kg ? String(profile.current_weight_kg) : "",
          targetWeight: profile?.target_weight_kg ? String(profile.target_weight_kg) : "",
          goal: profile?.fitness_goal ?? "fat_loss",
          experience: profile?.experience ?? "beginner",
          activity: profile?.activity_level ?? "light",
          foodPrefs: profile?.food_preferences ?? "",
          allergies: profile?.allergies ?? "",
          equipment: (profile?.equipment ?? "").split(",").filter(Boolean),
          trainingDays: (profile?.training_days ?? "").split(",").filter(Boolean),
        }}
      />
    </div>
  );
}
