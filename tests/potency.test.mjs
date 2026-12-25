import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gradeProduct, isSkinProduct, mgPerGram, vehicleOf } from "../scripts/potency.mjs";

const read = (name) => readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8");
const rows = JSON.parse(read("steroid-potency.json"));
const products = JSON.parse(read("products.json"));

function grade(ingredient, mg, dosage_form = "乳膏劑", extra = {}) {
  return gradeProduct({
    ingredient, dosage_form, strength: String(mg), strength_unit: "MG",
    strength_description: `EACH GM CONTAINS: ${mg} MG`, ...extra
  }, rows);
}

test("酯類不同，分級不同", () => {
  assert.equal(grade("HYDROCORTISONE", 10).potency_class, 7);
  assert.equal(grade("HYDROCORTISONE ACETATE", 10).potency_class, 7);
  assert.equal(grade("HYDROCORTISONE 17-BUTYRATE", 1).potency_class, 5);
  assert.equal(grade("BETAMETHASONE (AS DIPROPIONATE)", 0.5).potency_class, 2);
  assert.equal(grade("BETAMETHASONE (17-VALERATE)", 1).potency_class, 5);
  assert.equal(grade("BETAMETHASONE", 1).potency_class, null);
  assert.equal(grade("BETAMETHASONE", 0.5, "泡沫劑", { strength_description: "Each g contains: as dipropionate (0.643mg) 0.5 MG" }).potency_class, 2);
});

test("乳膏與軟膏、濃度會影響分級", () => {
  const cases = [
    ["MOMETASONE FUROATE", 1, 4, 2],
    ["BETAMETHASONE VALERATE", 1.2, 5, 3],
    ["BETAMETHASONE VALERATE", 0.6, 5, 5],
    ["FLUOCINOLONE ACETONIDE", 0.25, 5, 4],
    ["FLUOCINOLONE ACETONIDE", 0.1, 6, 6],
    ["TRIAMCINOLONE ACETONIDE", 1, 4, 4],
    ["TRIAMCINOLONE ACETONIDE", 5, 2, 2]
  ];
  for (const [name, mg, cream, ointment] of cases) {
    assert.equal(grade(name, mg).potency_class, cream, `${name} ${mg} cream`);
    assert.equal(grade(name, mg, "軟膏劑").potency_class, ointment, `${name} ${mg} ointment`);
  }
});

test("親水性軟膏與英文名為 Cream 的軟膏比照乳膏", () => {
  assert.equal(vehicleOf({ dosage_form: "軟膏劑", name_zh: "勇皮親水性軟膏", name_en: "" }), "cream");
  assert.equal(vehicleOf({ dosage_form: "軟膏劑", name_zh: "得克膚軟膏", name_en: "DERMACOMBIN CREAM" }), "cream");
  assert.equal(vehicleOf({ dosage_form: "軟膏劑", name_zh: "宏美軟膏", name_en: "HONMET OINTMENT" }), "ointment");
});

test("美國未收載的成分改用其他分類，不硬套美國級數", () => {
  const pick = ({ potency_class, tier }) => [potency_class, tier];
  assert.deepEqual(pick(grade("DIFLUCORTOLONE 21-VALERATE", 1)), [null, "potent"]);
  assert.deepEqual(pick(grade("CLOBETASONE BUTYRATE", 0.5)), [null, "moderate"]);
  assert.deepEqual(pick(grade("PREDNISOLONE", 5)), [null, "mild"]);
  assert.deepEqual(pick(grade("PREDNISOLONE VALERATE ACETATE", 1.5)), [null, "moderate"]);
  assert.deepEqual(pick(grade("METHYLPREDNISOLONE ACETATE", 2.5)), [null, null]);
});

test("含量換算", () => {
  const mg = (strength, strength_unit, strength_description) => mgPerGram({ strength, strength_unit, strength_description });
  assert.equal(mg("5", "MG", "EACH 5GM CONTAINS: 5 MG").value, 1);
  assert.equal(mg("0.5", "GM", "EACH 100GM CONTAINS: 0.5 GM").value, 5);
  assert.equal(mg("50", "MCG", "Each Gm contains: 50 MCG").value, 0.05);
  assert.equal(mg("0.25", "%", "EACH GM CONTAINS: 0.25 %").value, 2.5);
  assert.equal(mg("0", "MG", "EACH GM CONTAINS: (1.2MG) 1 0 MG").value, 1.2);
  assert.deepEqual(mg("0.25", "GM", "EACH GM CONTAINS: 0.25 GM"), { value: 0.25, suspect: true });
});

test("排除非皮膚外用，保留皮膚用藥", () => {
  assert.equal(isSkinProduct({ name_zh: "可體灌腸液", name_en: "CORTEMA ENEMA", indication: "潰瘍性結腸炎的輔助治療。" }), false);
  assert.equal(isSkinProduct({ name_zh: "治瘡軟膏", indication: "緩解因痔瘡所引起的症狀" }), false);
  assert.equal(isSkinProduct({ name_zh: "口舒樂藥膏", indication: "治療口內發炎及潰爛" }), false);
  assert.equal(isSkinProduct({ name_zh: "三用乳膏", indication: "濕疹、外耳炎、肛門搔癢" }), true);
  assert.equal(isSkinProduct({ name_zh: "乳膏", name_en: "ANTIBIOTIC CREAM", indication: "皮膚炎" }), true);
});

test("產出的資料與分級表一致，網頁檔與 JSON 同步", () => {
  for (const product of products) {
    const result = gradeProduct(product, rows);
    assert.equal(product.potency_class, result.potency_class, product.name_zh);
    assert.equal(product.tier, result.tier, product.name_zh);
    assert.ok(isSkinProduct(product), product.name_zh);
    assert.ok(result.potency_class || result.tier || result.potency_note, product.name_zh);
  }
  const js = read("products.js").replace(/^window\.STEROID_PRODUCTS = /, "").replace(/;\s*$/, "");
  assert.deepEqual(JSON.parse(js), products);
});

test("分級表每一列都有分級與出處，或有說明", () => {
  for (const row of rows) {
    assert.ok((row.class || row.tier) ? row.source : row.note, row.ingredient);
  }
});
