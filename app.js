(function () {
  const products = Array.isArray(window.STEROID_PRODUCTS) ? window.STEROID_PRODUCTS : [];
  const form = document.querySelector("#search-form");
  const input = document.querySelector("#query");
  const results = document.querySelector("#results");
  const exampleButtons = document.querySelectorAll("[data-example]");
  const PAGE_SIZE = 30;
  let hasUserSearched = false;

  const classMeta = {
    1: { zh: "非常強", note: "最強" },
    2: { zh: "強", note: "強效" },
    3: { zh: "中", note: "中偏強" },
    4: { zh: "中", note: "中等" },
    5: { zh: "中", note: "中偏弱" },
    6: { zh: "弱", note: "弱效" },
    7: { zh: "弱", note: "最弱" }
  };

  // 美國 7 級表沒有收載的成分，改用英國或日本分類；guide 是部位建議比照的美國級數。
  const tierMeta = {
    very_potent: { zh: "非常強", note: "無美國分級", guide: 1 },
    potent: { zh: "強", note: "無美國分級", guide: 2 },
    moderate: { zh: "中", note: "無美國分級", guide: 4 },
    mild: { zh: "弱", note: "無美國分級", guide: 7 }
  };

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[()（）"'.·,，、/\\\-_\s]+/g, "")
      .trim();
  }

  function hasCjk(value) {
    return /[\u3400-\u9fff]/.test(String(value || ""));
  }

  function text(value, fallback = "未提供") {
    const cleaned = String(value || "").trim();
    return cleaned || fallback;
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[char]);
  }

  function searchableFields(product) {
    return [
      product.license_no,
      product.name_zh,
      product.name_en,
      product.ingredient,
      ...(product.aliases || [])
    ].map(normalize);
  }

  function isOrderedMatch(needle, haystack) {
    let position = 0;
    for (const char of needle) {
      position = haystack.indexOf(char, position);
      if (position === -1) {
        return false;
      }
      position += 1;
    }
    return true;
  }

  function productMatches(product, normalizedQuery) {
    const fields = searchableFields(product);
    if (fields.join(" ").includes(normalizedQuery)) {
      return true;
    }
    if (!hasCjk(normalizedQuery) || normalizedQuery.length < 2) {
      return false;
    }
    return fields.some((field) => hasCjk(field) && isOrderedMatch(normalizedQuery, field));
  }

  function describePotency(product) {
    if (classMeta[product.potency_class]) {
      return { ...classMeta[product.potency_class], label: `美國第 ${product.potency_class} 級`, guide: product.potency_class };
    }
    if (tierMeta[product.tier]) {
      return { ...tierMeta[product.tier], label: product.tier_system };
    }
    return { zh: "未分級", note: "請詢問藥師", label: "無可靠分級", guide: null };
  }

  function siteGuidance(classNumber) {
    if (!classNumber) {
      return {
        suitable: "強度不明，請先詢問醫師或藥師再使用",
        caution: "確認強度前，避免用於臉、眼皮、鼠蹊、腋下、皮膚皺摺與兒童"
      };
    }
    if (classNumber <= 1) {
      return {
        suitable: "厚皮部位、手掌腳掌、嚴重角化病灶；需短期且依醫囑使用",
        caution: "避免臉、眼皮、鼠蹊、腋下、皮膚皺摺、兒童與大面積使用"
      };
    }
    if (classNumber === 2) {
      return {
        suitable: "軀幹、四肢較厚或較嚴重的發炎病灶；通常短期使用",
        caution: "不建議臉、眼皮、鼠蹊、腋下與皮膚皺摺，兒童需醫療人員評估"
      };
    }
    if (classNumber <= 5) {
      return {
        suitable: "多數軀幹與四肢發炎病灶；依病灶嚴重度選擇",
        caution: "臉、眼皮、鼠蹊、腋下、皮膚皺摺只適合短期且需謹慎"
      };
    }
    return {
      suitable: "臉、頸部、皮膚皺摺、兒童或較輕微病灶較常優先考慮",
      caution: "仍避免長期連續使用；眼皮周圍請依醫師或藥師指示"
    };
  }

  function renderProduct(product) {
    const meta = describePotency(product);
    const guidance = siteGuidance(meta.guide);
    const source = [
      `藥品資料：${text(product.source, "TFDA 官方開放資料")}`,
      product.potency_source ? `強度依據：${product.potency_source}` : ""
    ].filter(Boolean).join("。");

    return `
      <article class="result-card">
        <header class="result-header">
          <div>
            <h2 class="result-title">${escapeHtml(text(product.name_zh))}</h2>
            <p class="result-subtitle">${escapeHtml(text(product.name_en))}</p>
          </div>
          <div class="potency-badge class-${meta.guide || "unknown"}">
            <span>${escapeHtml(meta.label)}</span>
            <strong>${escapeHtml(meta.zh)}</strong>
            <span>${escapeHtml(meta.note)}</span>
          </div>
        </header>
        <div class="result-body">
          <div>
            <div class="field-grid">
              <div class="field"><span>許可證字號</span><strong>${escapeHtml(text(product.license_no))}</strong></div>
              <div class="field"><span>劑型</span><strong>${escapeHtml(text(product.dosage_form))}</strong></div>
              <div class="field"><span>成分</span><strong>${escapeHtml(text(product.ingredient))}</strong></div>
              <div class="field"><span>濃度</span><strong>${escapeHtml(text(product.strength_description || [product.strength, product.strength_unit].filter(Boolean).join(" ")))}</strong></div>
              <div class="field"><span>複方狀態</span><strong>${escapeHtml(product.is_combination ? `複方；其他成分：${(product.other_ingredients || []).join("、") || "詳見仿單"}` : "單一類固醇成分")}</strong></div>
            </div>
            ${product.potency_note ? `<p class="potency-note">分級說明：${escapeHtml(product.potency_note)}</p>` : ""}
            <p class="source-note">${escapeHtml(source)}</p>
          </div>
          <div class="site-list">
            <div><span>適合使用部位</span><strong>${escapeHtml(guidance.suitable)}</strong></div>
            <div><span>需避免或短期使用部位</span><strong class="warning">${escapeHtml(guidance.caution)}</strong></div>
            ${product.is_combination ? '<div><span>複方提醒</span><strong class="warning">複方藥膏可能含抗黴菌、抗生素或其他成分；部位建議仍需依實際診斷調整。</strong></div>' : ""}
          </div>
        </div>
      </article>
    `;
  }

  function renderEmpty(message) {
    results.innerHTML = `
      <div class="results-heading">
        <span>${hasUserSearched ? "搜尋結果" : "準備查詢"}</span>
        <strong>${hasUserSearched ? "查無符合資料" : "請輸入關鍵字"}</strong>
      </div>
      <div class="empty-state">${escapeHtml(message)}</div>
    `;
    focusResults();
  }

  function focusResults() {
    if (!hasUserSearched) {
      return;
    }
    results.classList.remove("results-highlight");
    window.requestAnimationFrame(() => {
      results.classList.add("results-highlight");
      results.scrollIntoView({ behavior: "smooth", block: "start" });
      window.setTimeout(() => results.classList.remove("results-highlight"), 1000);
    });
  }

  function search(query) {
    hasUserSearched = true;
    const normalized = normalize(query);
    if (normalized.length < 2) {
      renderEmpty("請輸入至少 2 個字元。可輸入中文商品名、英文商品名或成分名。");
      return;
    }

    const matches = products
      .filter((product) => productMatches(product, normalized));

    if (matches.length === 0) {
      renderEmpty("本工具查無此藥，但不代表它不含類固醇。請確認藥名，或查看仿單成分、詢問藥師。抗黴菌、抗生素或保濕藥膏不在本工具判讀範圍。");
      return;
    }

    results.innerHTML = `
      <div class="results-heading">
        <span>搜尋結果</span>
        <strong>找到 ${matches.length} 筆</strong>
      </div>
      <div class="results-list"></div>
      <button class="show-more" type="button"></button>
    `;
    const list = results.querySelector(".results-list");
    const more = results.querySelector(".show-more");
    let shown = 0;
    function showNextPage() {
      list.insertAdjacentHTML("beforeend", matches.slice(shown, shown + PAGE_SIZE).map(renderProduct).join(""));
      shown = Math.min(shown + PAGE_SIZE, matches.length);
      more.hidden = shown >= matches.length;
      more.textContent = `顯示更多（目前 ${shown} / ${matches.length} 筆）`;
    }
    more.addEventListener("click", showNextPage);
    showNextPage();
    focusResults();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    search(input.value);
  });

  exampleButtons.forEach((button) => {
    button.addEventListener("click", () => {
      input.value = button.dataset.example;
      search(input.value);
    });
  });

  renderEmpty(`目前載入 ${products.length} 筆外用類固醇資料。請輸入商品名或成分開始查詢。`);
})();
