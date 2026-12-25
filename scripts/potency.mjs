// 分級與篩選規則。update-data.mjs 產生資料時使用，網頁只讀取算好的結果。

export function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[()（）"'.·,，、/\\\-_\s]+/g, "")
    .trim();
}

function latinText(value) {
  return String(value || "").toLowerCase().normalize("NFKC");
}

export function hasCjk(value) {
  return /[\u3400-\u9fff]/.test(String(value || ""));
}

function latinTokens(value) {
  return latinText(value).match(/[a-z]+/g) || [];
}

// 回傳符合的字數，0 代表不符合。字數越多代表名稱越具體，
// 例如 hydrocortisone butyrate 要優先於 hydrocortisone。
function matchScore(ingredient, name) {
  if (hasCjk(name)) {
    return normalize(ingredient).includes(normalize(name)) ? 1 : 0;
  }
  const haystack = latinTokens(ingredient);
  const needles = latinTokens(name);
  let position = 0;
  for (const token of needles) {
    const next = haystack.indexOf(token, position);
    if (next === -1) {
      return 0;
    }
    position = next + 1;
  }
  return needles.length;
}

export function matchRows(ingredient, rows) {
  let best = 0;
  let matched = [];
  for (const row of rows) {
    const score = Math.max(...[row.ingredient, ...(row.aliases || [])].map((name) => matchScore(ingredient, name)));
    if (score > best) {
      best = score;
      matched = [row];
    } else if (score > 0 && score === best) {
      matched.push(row);
    }
  }
  return matched;
}

// 親水性／水溶性軟膏是水包油基劑，英文品名多為 Cream，效力比照乳膏。
export function vehicleOf(product) {
  const zh = String(product.name_zh || "").normalize("NFKC");
  const en = latinText(product.name_en);
  const form = String(product.dosage_form || "");
  if (/軟膏|油膏/.test(form)) {
    return /親水|水溶性|乳膏|霜/.test(zh) || /\bcream\b/.test(en) ? "cream" : "ointment";
  }
  if (/乳膏/.test(form)) {
    return "cream";
  }
  if (/霜/.test(form)) {
    return "cream";
  }
  if (/凝膠/.test(form)) {
    return "gel";
  }
  return /洗劑/.test(form) || /\blotion\b/.test(en) ? "lotion" : "solution";
}

const UNIT_TO_MG = { mg: 1, gm: 1000, g: 1000, mcg: 0.001, ug: 0.001, "mg/gm": 1, "mg/g": 1 };
const MAX_PLAUSIBLE_MG_PER_G = 100;

// 換算成每公克（或每毫升）含幾毫克。
export function mgPerGram(product) {
  const description = latinText(product.strength_description);
  const unit = latinText(product.strength_unit).trim();
  let value = Number.parseFloat(product.strength);

  if (!(value > 0)) {
    // 含量欄位空白或為 0 時，改讀標示文字，例如「(1.2MG)」。
    const labelled = description.match(/([\d.]+)\s*mg/);
    if (labelled && Number.parseFloat(labelled[1]) > 0) {
      return { value: Number.parseFloat(labelled[1]), suspect: false };
    }
    const percent = latinText(`${product.name_zh} ${product.name_en}`).match(/([\d.]+)\s*%/);
    return { value: percent ? Number.parseFloat(percent[1]) * 10 : null, suspect: false };
  }
  if (unit === "%") {
    return { value: value * 10, suspect: false };
  }
  if (!(unit in UNIT_TO_MG)) {
    return { value: null, suspect: false };
  }

  const per = description.match(/each\s*\(?\s*([\d.]+)\s*\(?\s*(?:gm|g|gram|ml|c\.?c)\b/);
  const denominator = per && Number.parseFloat(per[1]) > 0 ? Number.parseFloat(per[1]) : 1;
  const converted = Number(((value * UNIT_TO_MG[unit]) / denominator).toFixed(6));
  if (converted > MAX_PLAUSIBLE_MG_PER_G) {
    // 外用類固醇不可能超過 10%，視為官方資料把 MG 誤植為 GM。
    return { value: Number((value / denominator).toFixed(6)), suspect: true };
  }
  return { value: converted, suspect: false };
}

export function gradeProduct(product, rows) {
  // 有些品項把酯類寫在標示文字，例如「as dipropionate」，所以一併比對。
  const candidates = matchRows(`${product.ingredient} ${product.strength_description || ""}`, rows);
  if (candidates.length === 0) {
    return null;
  }
  const vehicle = vehicleOf(product);
  const strength = mgPerGram(product);
  const forVehicle = candidates.filter((row) => !row.vehicles || row.vehicles.includes(vehicle));
  const row = forVehicle.find((item) => {
    if (item.min_mg_per_g === undefined && item.max_mg_per_g === undefined) {
      return true;
    }
    return strength.value !== null
      && strength.value >= (item.min_mg_per_g ?? 0)
      && strength.value <= (item.max_mg_per_g ?? Number.POSITIVE_INFINITY);
  });

  const notes = [];
  if (row?.note) {
    notes.push(row.note);
  }
  if (!row) {
    notes.push("分級表沒有這個濃度或劑型的資料，未予分級。");
  }
  if (strength.suspect) {
    notes.push("官方資料的含量單位疑似誤植，已以 MG 判讀。");
  }
  return {
    potency_class: row?.class ?? null,
    tier: row?.tier ?? null,
    tier_system: row?.tier_system ?? "",
    potency_note: notes.join(""),
    potency_source: row?.source ?? "",
    aliases: [...new Set(candidates.flatMap((item) => item.aliases || []).filter(hasCjk))]
  };
}

// 只有痔瘡、腸道或口腔適應症、沒有任何皮膚適應症的製劑，不屬於皮膚外用。
export function isSkinProduct({ name_zh, name_en, dosage_form, package: pack, indication }) {
  const route = [name_zh, name_en, dosage_form, pack].join(" ");
  if (/(鼻用|鼻腔|噴液|噴霧|吸入|點眼|眼用|眼藥|點耳|耳滴|耳用|口內|口腔|(?<!外用)懸液|痔|肛門|灌腸|直腸|陰道|私密|\bnasal\b|\bspray\b|inhal|ophthalm|\beye\b|\botic\b|\bear drops\b|\boral\b|orabase|hemorrhoid|haemorrhoid|\bprocto|\brectal\b|\benema\b|vaginal)/i.test(route)) {
    return false;
  }
  const use = String(indication || "");
  return !(/(痔|結腸炎|直腸|口腔|口內|牙齦)/.test(use) && !/(皮膚|濕疹|皮炎|癬|癢疹)/.test(use));
}
