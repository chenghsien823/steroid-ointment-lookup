import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { gradeProduct, isSkinProduct, matchRows, mgPerGram, normalize } from "./potency.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const dataDir = path.join(root, "data");
const licenseUrl = "https://data.fda.gov.tw/data/opendata/export/37/csv";
const ingredientUrl = "https://data.fda.gov.tw/data/opendata/export/43/csv";

// 逐字解析，欄位內的換行（在引號中）才不會被誤認為下一筆。
function parseCsv(text) {
  const records = [];
  let row = [];
  let cell = "";
  let quoted = false;

  function endRow() {
    row.push(cell);
    cell = "";
    if (row.some(Boolean)) {
      records.push(row);
    }
    row = [];
  }

  const input = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char !== '"') {
        cell += char;
      } else if (input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = false;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      endRow();
    } else if (char !== "\r") {
      cell += char;
    }
  }
  endRow();

  const headers = records.shift() || [];
  return records.map((record) => Object.fromEntries(headers.map((header, index) => [header, record[index] || ""])));
}

function splitIngredientName(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

async function downloadCsv(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download failed ${response.status}: ${url}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.subarray(0, 2).toString("utf8") === "PK") {
    return unzipFirstFile(buffer).toString("utf8");
  }
  return buffer.toString("utf8");
}

function unzipFirstFile(buffer) {
  const eocdSignature = 0x06054b50;
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= 0; offset -= 1) {
    if (buffer.readUInt32LE(offset) === eocdSignature) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Cannot find ZIP central directory.");
  }

  const centralOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (buffer.readUInt32LE(centralOffset) !== 0x02014b50) {
    throw new Error("Invalid ZIP central directory.");
  }

  const method = buffer.readUInt16LE(centralOffset + 10);
  const compressedSize = buffer.readUInt32LE(centralOffset + 20);
  const localHeaderOffset = buffer.readUInt32LE(centralOffset + 42);
  const fileNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
  const extraLength = buffer.readUInt16LE(localHeaderOffset + 28);
  const dataOffset = localHeaderOffset + 30 + fileNameLength + extraLength;
  const compressed = buffer.subarray(dataOffset, dataOffset + compressedSize);

  if (method === 0) {
    return compressed;
  }
  if (method === 8) {
    return inflateRawSync(compressed);
  }
  throw new Error(`Unsupported ZIP compression method: ${method}`);
}

function isTopical(record) {
  const dosage = `${record["劑型"] || ""} ${record["包裝"] || ""}`;
  return /(乳膏|軟膏|凝膠|外用|洗劑|洗髮劑|泡沫劑|擦劑|霜劑|液劑|油膏|cream|ointment|gel|lotion|topical|solution)/i.test(dosage) && isSkinProduct({
    name_zh: record["中文品名"],
    name_en: record["英文品名"],
    dosage_form: record["劑型"],
    package: record["包裝"],
    indication: record["適應症"]
  });
}

function groupByLicense(rows) {
  const groups = new Map();
  for (const row of rows) {
    const licenseNo = row["許可證字號"];
    if (!groups.has(licenseNo)) {
      groups.set(licenseNo, []);
    }
    groups.get(licenseNo).push(row);
  }
  return groups;
}

async function buildFromTfda(potencyRows) {
  const [licenseCsv, ingredientCsv] = await Promise.all([
    downloadCsv(licenseUrl),
    downloadCsv(ingredientUrl)
  ]);
  const licenses = parseCsv(licenseCsv).filter(isTopical);
  const ingredientsByLicense = groupByLicense(parseCsv(ingredientCsv));
  console.log(`Topical candidate licenses: ${licenses.length}`);

  const products = [];
  const seen = new Set();
  function pushProduct(license, ingredient, otherIngredients, source) {
    const product = {
      license_no: clean(license["許可證字號"]),
      name_zh: clean(license["中文品名"]),
      name_en: clean(license["英文品名"]),
      aliases: [],
      dosage_form: clean(license["劑型"]),
      package: clean(license["包裝"]),
      drug_category: clean(license["藥品類別"]),
      indication: clean(license["適應症"]),
      ingredient: splitIngredientName(ingredient["成分名稱"]),
      is_combination: otherIngredients.length > 0,
      other_ingredients: otherIngredients,
      strength: clean(ingredient["含量"]),
      strength_unit: clean(ingredient["含量單位"]),
      strength_description: clean([ingredient["處方標示"], ingredient["含量描述"], ingredient["含量"], ingredient["含量單位"]].filter(Boolean).join(" ")),
      source
    };
    // 同一許可證的不同香味或配方，類固醇含量相同時只留一筆。
    const key = [product.license_no, normalize(product.ingredient), mgPerGram(product).value ?? product.strength_description].join("|");
    if (!seen.has(key)) {
      seen.add(key);
      products.push(product);
    }
  }

  for (const license of licenses) {
    const listed = ingredientsByLicense.get(license["許可證字號"]) || [];
    // 同一許可證若已列出酯類（如 betamethasone valerate），就略過重複列出的基底（betamethasone）。
    const all = listed.filter((item) => {
      const name = normalize(item["成分名稱"]);
      return matchRows(item["成分名稱"], potencyRows).length === 0
        || !listed.some((other) => normalize(other["成分名稱"]).length > name.length && normalize(other["成分名稱"]).startsWith(name));
    });
    const steroids = all.filter((item) => matchRows(item["成分名稱"], potencyRows).length > 0);
    for (const ingredient of steroids) {
      const own = normalize(ingredient["成分名稱"]);
      const others = new Map(all
        .map((item) => splitIngredientName(item["成分名稱"]))
        .filter((name) => name && normalize(name) !== own)
        .map((name) => [normalize(name), name]));
      pushProduct(license, ingredient, [...others.values()], "TFDA 9123 未註銷藥品許可證 + 9121 藥品詳細處方成分");
    }
    const summary = clean(license["主成分略述"]);
    if (steroids.length === 0 && matchRows(summary, potencyRows).length > 0) {
      pushProduct(license, { "成分名稱": summary }, [], "TFDA 9123 未註銷藥品許可證主成分略述；9121 詳細成分缺資料");
    }
  }
  return products;
}

async function main() {
  await mkdir(dataDir, { recursive: true });
  const productsPath = path.join(dataDir, "products.json");
  const potencyRows = JSON.parse(await readFile(path.join(dataDir, "steroid-potency.json"), "utf8"));

  // --regrade：不連線，只用目前的 products.json 重新篩選與分級。
  const raw = process.argv.includes("--regrade")
    ? JSON.parse(await readFile(productsPath, "utf8")).filter(isSkinProduct)
    : await buildFromTfda(potencyRows);
  const products = raw
    .map((product) => ({ ...product, ...gradeProduct(product, potencyRows) }))
    .sort((a, b) => `${a.name_zh}${a.name_en}`.localeCompare(`${b.name_zh}${b.name_en}`, "zh-Hant"));

  const json = JSON.stringify(products, null, 2);
  await writeFile(productsPath, `${json}\n`, "utf8");
  await writeFile(path.join(dataDir, "products.js"), `window.STEROID_PRODUCTS = ${json};\n`, "utf8");
  console.log(`Generated ${products.length} topical steroid product rows.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
