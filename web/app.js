// API 路由前缀
const WORKER_API_URL = "/api/esims";
const CARD_WRITE_PATHS = new Set([
  WORKER_API_URL,
  WORKER_API_URL + "/batch",
  WORKER_API_URL + "/import",
]);
let esimData = [];
let dataRevision = null;
let lastWriteRevision = null;
let fetchGeneration = 0;
let sessionGeneration = 0;
let pendingMutation = null;
let editingRevision = null;
let formTarget = null;
let importTarget = null;
let countdownInterval;
let batchMode = false;
let selectedIds = new Set();
let currentSort = { key: "remainDays", asc: true };
let searchTimer = null;
const cardRenderCache = new Map();
let renewTarget = null; // { id, cycle, cycleUnit, expireDate, name } 或 { isBatch: true, cards, ids, visibleIds, revision }
let renewalHistoryTarget = null;
const LOGIN_BUTTON_LABEL = document.getElementById("loginBtn").innerHTML;
const SEND_CODE_LABEL = document.getElementById("sendCodeBtn").innerHTML;
const IMPORT_BUTTON_LABEL = document.getElementById("importBtn").innerHTML;
let formNoRenewal = false; // 表单当前是否按“无需保号”处理（与界面显示保持一致）
let telegramButtonsEnabled = false; // 服务端是否已为提醒消息启用续期按钮
let statusFilter = "all"; // all | safe | warning | danger | noRenewal | archived
let tagFilter = "";
let notifyMode = "daily";
let ratesSnapshot = null;
let editingRatesSnapshot = null;
let quarantineItems = [];

function applyTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  document.querySelectorAll(".theme-toggle-btn").forEach((button) => {
    const label = dark ? "切换至浅色模式" : "切换至深色模式";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.querySelector("i").className = dark
      ? "fa-solid fa-sun"
      : "fa-solid fa-moon";
  });
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem("esim_theme");
  } catch {}
  const prefersDark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved ? saved === "dark" : prefersDark);
}

function reduceMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function toggleTheme(button) {
  const nextDark = !document.documentElement.classList.contains("dark");
  const change = () => {
    applyTheme(nextDark);
    try {
      localStorage.setItem("esim_theme", nextDark ? "dark" : "light");
    } catch {}
  };
  if (!button || !document.startViewTransition || reduceMotion()) {
    change();
    return;
  }
  const rect = button.getBoundingClientRect();
  const root = document.documentElement;
  root.style.setProperty("--switch-x", rect.left + rect.width / 2 + "px");
  root.style.setProperty("--switch-y", rect.top + rect.height / 2 + "px");
  document.startViewTransition(change);
}

initTheme();

// Track light only on the small, reflective surfaces. No document-wide
// pointer listener or idle frame loop, even with hundreds of number cards.
let glintFrame;
function trackGlint(event) {
  if (event.pointerType === "touch" || reduceMotion()) return;
  const surface = event.target.closest(".login-panel, .stat-card");
  if (!surface) return;
  cancelAnimationFrame(glintFrame);
  glintFrame = requestAnimationFrame(() => {
    const rect = surface.getBoundingClientRect();
    surface.style.setProperty("--glint-x", event.clientX - rect.left + "px");
    surface.style.setProperty("--glint-y", event.clientY - rect.top + "px");
  });
}
for (const selector of [".login-panel", "#stats-container"])
  document.querySelector(selector).addEventListener("pointermove", trackGlint);

// ================= XSS 防护 =================
function escapeHTML(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ================= 周期计算工具函数 =================
function getCycleUnitLabel(unit) {
  const labels = { day: "天", month: "个月", quarter: "季度", year: "年" };
  return labels[unit] || "天";
}

function updateCurrentDate() {
  document.getElementById("current-date").innerText =
    todayString() + "（北京时间）";
}

updateCurrentDate();

window.onload = () => {
  if (sessionStorage.getItem("esim_auth_token")) {
    fetchEsimData();
  }
};

function getAuthHeaders() {
  return {
    "Content-Type": "application/json",
    Authorization:
      "Bearer " + (sessionStorage.getItem("esim_auth_token") || ""),
  };
}
function normalizeRevision(value) {
  if (!value) return null;
  const match = /^(?:W\/)?"(\d+)"$/.exec(value.trim());
  if (match) return match[1];
  return /^\d+$/.test(value.trim()) ? value.trim() : null;
}
function responseRevision(response) {
  return normalizeRevision(
    response.headers.get("X-Data-Revision") || response.headers.get("ETag"),
  );
}
async function apiRequest(url, options = {}) {
  const generation = sessionGeneration;
  const response = await fetch(url, options);
  if (generation !== sessionGeneration) {
    response.body?.cancel().catch(() => {});
    throw new Error("登录状态已变更");
  }
  if (!response.ok) {
    if (
      response.status === 401 &&
      options.headers?.Authorization === getAuthHeaders().Authorization
    )
      await logout(false);
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || "操作失败，请稍后重试");
  }
  return response;
}
async function mutate(url, method, body, revision = dataRevision) {
  if (pendingMutation) throw new Error("上一项操作尚未完成，请稍候");
  const generation = sessionGeneration;
  pendingMutation = url;
  try {
    const normalizedRevision = normalizeRevision(revision);
    const response = await apiRequest(url, {
      method,
      headers: {
        ...getAuthHeaders(),
        ...(normalizedRevision
          ? {
              "X-Data-Revision": normalizedRevision,
              "If-Match": `"${normalizedRevision}"`,
            }
          : {}),
      },
      body: JSON.stringify(body),
    });
    if (generation === sessionGeneration && CARD_WRITE_PATHS.has(url)) {
      // The old list cannot be exported while a post-write reload is pending
      // or failed. Also discard any list request started before the write.
      fetchGeneration++;
      dataRevision = null;
      lastWriteRevision = responseRevision(response);
    }
    return response;
  } finally {
    if (generation === sessionGeneration) pendingMutation = null;
  }
}

// The native input owns autofill, selection, and keyboard navigation. The six
// decorative cells mirror it, so assistive tools only encounter one field.
const codeInput = document.getElementById("authCode");
const codeDigits = document.querySelectorAll(".code-digits span");
const authHint = document.getElementById("authHint");
const defaultHint = authHint.querySelector("span").textContent;

function setAuthHint(message = defaultHint, error = false) {
  authHint.querySelector("span").textContent = message;
  authHint.classList.toggle("error", error);
  codeInput.setAttribute("aria-invalid", String(error));
}

function syncCodeDigits() {
  const { value, selectionStart, selectionEnd } = codeInput;
  codeDigits.forEach((cell, index) => {
    const digit = value[index] || "";
    if (cell.textContent !== digit) cell.textContent = digit;
    cell.classList.toggle("current", index === Math.min(selectionStart, 5));
    cell.classList.toggle(
      "selected",
      index >= selectionStart && index < selectionEnd,
    );
  });
}

codeInput.addEventListener("input", () => {
  const clean = codeInput.value.replace(/\D/g, "");
  if (clean !== codeInput.value) codeInput.value = clean;
  if (authHint.classList.contains("error")) setAuthHint();
  syncCodeDigits();
});
codeInput.addEventListener("paste", (event) => {
  const digits = event.clipboardData?.getData("text").replace(/[\s-]/g, "");
  if (!/^\d{6}$/.test(digits)) return;
  event.preventDefault();
  codeInput.value = digits;
  codeInput.dispatchEvent(new Event("input", { bubbles: true }));
});
codeInput.addEventListener("click", (event) => {
  if (!event.detail || !codeInput.clientWidth) return;
  const index = Math.floor((event.offsetX * 6) / codeInput.clientWidth);
  codeInput.setSelectionRange(index, index + 1);
  syncCodeDigits();
});
for (const name of ["focus", "selectionchange", "keyup", "select"])
  codeInput.addEventListener(name, syncCodeDigits);

function resetCode() {
  codeInput.value = "";
  setAuthHint();
  syncCodeDigits();
}

async function sendAuthCode() {
  const btn = document.getElementById("sendCodeBtn");
  if (btn.disabled) return;
  const generation = sessionGeneration;
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i> 发送中...';

  try {
    const response = await fetch("/api/auth/send", { method: "POST" });
    const data = await response.json();
    if (generation !== sessionGeneration) return;

    if (response.ok && data.success) {
      sessionStorage.setItem("esim_challenge_id", data.challengeId);
      clearInterval(countdownInterval);
      resetCode();
      setAuthHint("验证码已发送至 Telegram，5 分钟内有效");
      codeInput.focus();
      let timeLeft = 60;
      btn.innerHTML = `<i class="fa-solid fa-clock mr-2"></i> ${timeLeft} 秒后可重发`;
      countdownInterval = setInterval(() => {
        timeLeft--;
        if (timeLeft <= 0) {
          clearInterval(countdownInterval);
          btn.disabled = false;
          btn.innerHTML = SEND_CODE_LABEL;
        } else {
          btn.innerHTML = `<i class="fa-solid fa-clock mr-2"></i> ${timeLeft} 秒后可重发`;
        }
      }, 1000);
    } else {
      setAuthHint(data.message || "请先配置 Telegram 机器人", true);
      btn.disabled = false;
      btn.innerHTML = SEND_CODE_LABEL;
    }
  } catch (e) {
    if (generation !== sessionGeneration) return;
    setAuthHint("网络错误，发送失败", true);
    btn.disabled = false;
    btn.innerHTML = SEND_CODE_LABEL;
  }
}

async function verifyCode() {
  const generation = sessionGeneration;
  const code = document.getElementById("authCode").value.trim();
  const challengeId = sessionStorage.getItem("esim_challenge_id");
  if (!challengeId || !/^\d{6}$/.test(code)) {
    setAuthHint(
      challengeId ? "请输入 6 位数字验证码" : "请先获取 Telegram 验证码",
      true,
    );
    (challengeId ? codeInput : document.getElementById("sendCodeBtn")).focus();
    return;
  }
  const btn = document.getElementById("loginBtn");
  if (btn.disabled) return;
  btn.disabled = true;
  btn.textContent = "验证中...";
  try {
    const response = await fetch("/api/auth/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, challengeId }),
    });
    const data = await response.json();
    if (generation !== sessionGeneration) return;
    if (!response.ok || !data.success)
      throw new Error(data.message || "验证失败");
    sessionGeneration++;
    sessionStorage.setItem("esim_auth_token", data.token);
    sessionStorage.removeItem("esim_challenge_id");
    resetCode();
    await fetchEsimData();
  } catch (e) {
    if (generation !== sessionGeneration) return;
    setAuthHint(e.message || "网络错误，验证失败", true);
    codeInput.focus();
    codeInput.select();
  } finally {
    btn.disabled = false;
    btn.innerHTML = LOGIN_BUTTON_LABEL;
  }
}

function setBatchButtonVisual(active) {
  document
    .getElementById("batchModeBtn")
    .setAttribute("aria-pressed", String(active));
}

async function logout(revoke = true) {
  const headers = getAuthHeaders();
  fetchGeneration++;
  sessionGeneration++;
  pendingMutation = null;
  sessionStorage.removeItem("esim_auth_token");
  sessionStorage.removeItem("esim_challenge_id");
  esimData = [];
  cardRenderCache.clear();
  clearTimeout(searchTimer);
  dataRevision = null;
  lastWriteRevision = null;
  selectedIds.clear();
  batchMode = false;
  editingRevision = null;
  formTarget = null;
  renewTarget = null;
  renewalHistoryTarget = null;
  importTarget = null;
  clearInterval(countdownInterval);
  document.getElementById("login-container").classList.remove("hidden");
  document.getElementById("main-container").classList.add("hidden");
  document.getElementById("main-container").classList.remove("batch-mode");
  document.getElementById("batchBar").classList.remove("show");
  document.getElementById("batchBar").hidden = true;
  document.getElementById("esim-container").replaceChildren();
  document.getElementById("stats-container").replaceChildren();
  document.getElementById("searchInput").value = "";
  document.getElementById("service-status").textContent = "";
  document.getElementById("refreshBtn").removeAttribute("aria-busy");
  document.getElementById("telegramButtonsBtn").classList.add("hidden");
  telegramButtonsEnabled = false;
  statusFilter = "all";
  tagFilter = "";
  notifyMode = "daily";
  ratesSnapshot = null;
  editingRatesSnapshot = null;
  editingRatesDraft = {};
  quarantineItems = [];
  for (const id of [
    "quarantineList",
    "renewalHistoryTitle",
    "renewalHistorySummary",
    "renewalHistoryList",
    "renewSimInfo",
    "renewBatchPreview",
    "renewPreviewToday",
    "renewPreviewExpiry",
    "ratesList",
  ])
    document.getElementById(id).replaceChildren();
  document.getElementById("cost-summary").classList.add("hidden");
  document.getElementById("cost-summary").replaceChildren();
  document.getElementById("status-filter-container").replaceChildren();
  document.getElementById("tag-filter-container").replaceChildren();
  setBatchButtonVisual(false);
  toggleFilters(false);
  document.getElementById("filterCount").textContent = "";
  for (const id of [
    "addModal",
    "renewModal",
    "renewalHistoryModal",
    "importModal",
    "exportModal",
    "quarantineModal",
    "notifyModal",
    "ratesModal",
  ])
    hideDialog(id);
  document.getElementById("addForm").reset();
  document.getElementById("submitBtn").disabled = false;
  document.getElementById("submitBtn").textContent = "保存并监控";
  populatePhoneCards("", "");
  document.getElementById("simName").dataset.presetBrand = "";
  updatePhoneCardHint();
  simCurrencyPicker.reset();
  renewalCurrencyPicker.reset();
  for (const id of [
    "exportPassword",
    "importPassword",
    "importFile",
    "renewCostInput",
    "newRateCode",
    "newRateValue",
  ])
    document.getElementById(id).value = "";
  resetCode();
  document.getElementById("loginBtn").disabled = false;
  document.getElementById("loginBtn").innerHTML = LOGIN_BUTTON_LABEL;
  document.getElementById("sendCodeBtn").disabled = false;
  document.getElementById("sendCodeBtn").innerHTML = SEND_CODE_LABEL;
  updateSelectedCount();
  if (revoke && headers.Authorization !== "Bearer ") {
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        headers,
      });
      if (!response.ok && response.status !== 401) throw new Error();
    } catch {
      alert(
        "本机已退出，但服务器会话注销失败。请检查网络；原会话将在到期后失效。",
      );
    }
  }
}

function debouncedFilter() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    filterAndRender();
  }, 150);
}

function getCardStatus(sim, today = todayString()) {
  if (sim.archived) return "archived";
  if (sim.noRenewal) return "noRenewal";
  const days = daysBetween(today, sim.expireDate);
  const reminder = sim.reminderDays ?? 15;
  if (days <= reminder) return "danger";
  if (days <= reminder * 3) return "warning";
  return "safe";
}

function setStatusFilter(filter) {
  statusFilter = filter !== "all" && statusFilter === filter ? "all" : filter;
  filterAndRender();
}

function setTagFilter(tag) {
  tagFilter = tagFilter === tag ? "" : tag;
  filterAndRender();
}

// 根据当前搜索与筛选条件，计算下一次渲染的卡片。
function filteredEsims() {
  const query = (document.getElementById("searchInput").value || "")
    .trim()
    .toLowerCase();
  const today = todayString();
  return esimData.filter((sim) => {
    const status = getCardStatus(sim, today);
    if (statusFilter === "archived") {
      if (status !== "archived") return false;
    } else {
      if (status === "archived") return false;
      if (statusFilter === "safe" && !["safe", "noRenewal"].includes(status))
        return false;
      if (
        ["warning", "danger", "noRenewal"].includes(statusFilter) &&
        status !== statusFilter
      )
        return false;
    }
    if (tagFilter && !(sim.tags || []).includes(tagFilter)) return false;
    if (!query) return true;
    const name = (sim.name || "").toLowerCase();
    const number = (sim.number || "").toLowerCase();
    const account = (sim.account || "").toLowerCase();
    const remark = (sim.remark || "").toLowerCase();
    const tags = (sim.tags || []).join(" ").toLowerCase();
    const brand = (
      PHONE_CARDS.find((card) => card.id === sim.brandId)?.name || ""
    ).toLowerCase();
    return (
      name.includes(query) ||
      number.includes(query) ||
      brand.includes(query) ||
      account.includes(query) ||
      remark.includes(query) ||
      tags.includes(query)
    );
  });
}

function renderedCardBoxes() {
  return [...document.querySelectorAll("#esim-container .card-select-input")];
}

// Search input can change before the debounced render. Use what is on screen.
function visibleSelectedEsims() {
  const ids = new Set(
    renderedCardBoxes()
      .filter((box) => box.checked)
      .map((box) => box.dataset.selectId),
  );
  return esimData.filter((sim) => ids.has(sim.id));
}

function filterAndRender() {
  // A refresh may have removed the last card matching a dynamic filter.
  const counts = renderFilterBars();
  renderStats(counts);
  renderCards(filteredEsims());
}

function setSort(key) {
  if (currentSort.key === key) {
    currentSort.asc = !currentSort.asc;
  } else {
    currentSort.key = key;
    currentSort.asc = true;
  }
  // 更新按钮 UI
  document.querySelectorAll(".sort-btn").forEach((btn) => {
    btn.classList.remove("active");
    btn.setAttribute("aria-pressed", "false");
    btn.querySelector(".sort-dir").textContent = "";
  });
  const activeBtn = document.getElementById("sort-" + key);
  if (activeBtn) {
    activeBtn.classList.add("active");
    activeBtn.setAttribute("aria-pressed", "true");
    activeBtn.querySelector(".sort-dir").textContent = currentSort.asc
      ? "↑"
      : "↓";
  }
  filterAndRender();
}

function sortEsims(esims) {
  return [...esims].sort((a, b) => {
    let cmp = 0;
    if (currentSort.key === "remainDays")
      cmp = (a.expireDate || "9999-12-31").localeCompare(
        b.expireDate || "9999-12-31",
      );
    if (currentSort.key === "name") cmp = a.name.localeCompare(b.name, "zh-CN");
    if (currentSort.key === "addTime") {
      if (!a.createdAt || !b.createdAt)
        return !a.createdAt && !b.createdAt ? 0 : !a.createdAt ? 1 : -1;
      cmp = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    }
    return currentSort.asc ? cmp : -cmp;
  });
}

function toggleBatchMode() {
  batchMode = !batchMode;
  selectedIds.clear();
  const container = document.getElementById("main-container");
  const bar = document.getElementById("batchBar");
  bar.hidden = !batchMode;

  if (batchMode) {
    container.classList.add("batch-mode");
    bar.classList.add("show");
  } else {
    container.classList.remove("batch-mode");
    bar.classList.remove("show");
  }
  setBatchButtonVisual(batchMode);
  updateSelectedCount();
  // 重新渲染以显示/隐藏复选框
  filterAndRender();
}

function toggleCardSelection(id, checkbox) {
  if (checkbox.checked) {
    selectedIds.add(id);
  } else {
    selectedIds.delete(id);
  }
  // 更新卡片样式
  const card = checkbox.closest(".glass-card");
  if (card) {
    card.classList.toggle("card-selected", checkbox.checked);
  }
  updateSelectedCount();
}

function toggleSelectAll(checked) {
  // 只增删当前显示的卡片，被搜索隐藏的选择保持不变
  for (const box of renderedCardBoxes()) {
    if (checked) selectedIds.add(box.dataset.selectId);
    else selectedIds.delete(box.dataset.selectId);
    box.checked = checked;
    box.closest(".glass-card")?.classList.toggle("card-selected", checked);
  }
  updateSelectedCount();
}

function updateSelectedCount() {
  const boxes = renderedCardBoxes();
  const selected = boxes.filter((cb) => cb.checked).length;
  // 计数与批量操作范围一致：只统计当前可见的已选卡片
  document.getElementById("selectedCount").textContent = selected;
  const all = document.getElementById("selectAllCheckbox");
  all.checked = boxes.length > 0 && selected === boxes.length;
  all.indeterminate = selected > 0 && selected < boxes.length;
}

function batchRenew() {
  const visible = visibleSelectedEsims();
  if (!visible.length) return alert("请先选择要续期的卡片");
  const selected = visible.filter((s) => !s.noRenewal);
  if (!selected.length) return alert("选中的卡片均无需保号，无需续期");
  openBatchRenewModal(selected, visible);
}

async function batchDelete() {
  const ids = visibleSelectedEsims().map((s) => s.id);
  if (
    !ids.length ||
    !confirm("确定删除选中的 " + ids.length + " 张卡片？此操作不可撤销。")
  )
    return;
  try {
    await mutate(WORKER_API_URL + "/batch", "DELETE", { ids });
    ids.forEach((id) => selectedIds.delete(id));
    await fetchEsimData();
  } catch (e) {
    alert(e.message);
  }
}

async function fetchEsimData() {
  const generation = ++fetchGeneration;
  const refresh = document.getElementById("refreshBtn");
  refresh.setAttribute("aria-busy", "true");
  const container = document.getElementById("esim-container");
  try {
    const response = await apiRequest(WORKER_API_URL, {
      headers: getAuthHeaders(),
    });
    const cards = await response.json();
    if (
      generation !== fetchGeneration ||
      !sessionStorage.getItem("esim_auth_token")
    )
      return;
    const revision = responseRevision(response);
    if (
      lastWriteRevision &&
      (!revision || Number(revision) < Number(lastWriteRevision))
    )
      throw new Error("尚未加载到最新的卡片数据");
    esimData = cards;
    dataRevision = revision;
    selectedIds = new Set(
      [...selectedIds].filter((id) => cards.some((card) => card.id === id)),
    );
    document.getElementById("login-container").classList.add("hidden");
    document.getElementById("main-container").classList.remove("hidden");
    filterAndRender();
    const ratesAtRequest = ratesSnapshot;
    const statusResponse = await apiRequest(WORKER_API_URL + "/status", {
      headers: getAuthHeaders(),
    });
    const status = await statusResponse.json();
    if (generation !== fetchGeneration) return;
    const messages = [];
    if (status.quarantineCount)
      messages.push(status.quarantineCount + " 条旧记录需修正，原数据已保留。");
    if (status.pendingNotifications)
      messages.push(status.pendingNotifications + " 条提醒等待发送或重试。");
    if (status.failedNotifications)
      messages.push(
        status.failedNotifications + " 条提醒发送失败，请检查 Telegram 配置。",
      );
    document.getElementById("service-status").textContent = messages.join(" ");
    document
      .getElementById("quarantineBtn")
      .classList.toggle("hidden", !status.quarantineCount);
    document
      .getElementById("retryNotificationsBtn")
      .classList.toggle("hidden", !status.failedNotifications);
    notifyMode = status.notifyMode === "milestones" ? "milestones" : "daily";
    if (ratesAtRequest === ratesSnapshot) {
      ratesSnapshot = {
        rates: status.exchangeRates || {},
        revision: status.ratesRevision,
      };
    }
    renderCostSummary();
    setTelegramButtonsState(!!status.telegramButtons);
  } catch (e) {
    if (generation !== fetchGeneration) return;
    if (sessionStorage.getItem("esim_auth_token")) {
      document.getElementById("login-container").classList.add("hidden");
      document.getElementById("main-container").classList.remove("hidden");
      document.getElementById("service-status").textContent =
        e.message + "，可点击刷新重试。";
      if (!esimData.length) container.textContent = "暂时无法加载数据。";
    }
  } finally {
    if (generation === fetchGeneration) refresh.removeAttribute("aria-busy");
  }
}

function toggleFilters(force) {
  const toggle = document.getElementById("filterToggle");
  const expanded = force ?? toggle.getAttribute("aria-expanded") !== "true";
  toggle.setAttribute("aria-expanded", String(expanded));
}

function renderFilterBars() {
  const statusContainer = document.getElementById("status-filter-container");
  const tagContainer = document.getElementById("tag-filter-container");
  const today = todayString();
  const counts = {
    all: 0,
    safe: 0,
    warning: 0,
    danger: 0,
    noRenewal: 0,
    archived: 0,
  };
  const allTags = new Set();
  for (const sim of esimData) {
    const status = getCardStatus(sim, today);
    if (status === "archived") {
      counts.archived++;
    } else {
      counts.all++;
      if (status === "noRenewal") {
        counts.noRenewal++;
        counts.safe++;
      } else {
        counts[status]++;
      }
    }
    for (const tag of sim.tags || []) allTags.add(tag);
  }
  if (tagFilter && !allTags.has(tagFilter)) tagFilter = "";
  if (["archived", "noRenewal"].includes(statusFilter) && !counts[statusFilter])
    statusFilter = "all";
  const filterCount = Number(statusFilter !== "all") + Number(!!tagFilter);
  document.getElementById("filterCount").textContent = filterCount
    ? String(filterCount)
    : "";
  const pills = [
    { key: "all", label: `全部活跃 (${counts.all})`, dot: "bg-blue-500" },
    {
      key: "danger",
      label: `告警/过期 (${counts.danger})`,
      dot: "bg-rose-500",
    },
    {
      key: "warning",
      label: `建议关注 (${counts.warning})`,
      dot: "bg-amber-400",
    },
    { key: "safe", label: `安全 (${counts.safe})`, dot: "bg-emerald-500" },
    ...(counts.noRenewal
      ? [
          {
            key: "noRenewal",
            label: `无需保号 (${counts.noRenewal})`,
            dot: "bg-teal-500",
          },
        ]
      : []),
    ...(counts.archived
      ? [
          {
            key: "archived",
            label: `已归档 (${counts.archived})`,
            dot: "bg-slate-400",
          },
        ]
      : []),
  ];
  // Preserve keyboard focus when a search or a status change updates counts.
  const focused = document.activeElement;
  const previous = focused?.closest("#filter-bar button")?.dataset;
  statusContainer.innerHTML = pills
    .map(
      ({ key, label, dot }) =>
        `<button type="button" data-status-filter="${key}" aria-pressed="${statusFilter === key}">
       <span class="w-1.5 h-1.5 rounded-full ${dot}"></span>${escapeHTML(label)}
     </button>`,
    )
    .join("");
  tagContainer.innerHTML = [...allTags]
    .sort((a, b) => a.localeCompare(b, "zh-CN"))
    .map(
      (tag) =>
        `<button type="button" data-tag-filter="${escapeHTML(tag)}" aria-pressed="${tagFilter === tag}"># ${escapeHTML(tag)}</button>`,
    )
    .join("");
  if (previous) {
    const key = previous.statusFilter ? "statusFilter" : "tagFilter";
    const buttons = document.querySelectorAll("#filter-bar button");
    [...buttons]
      .find((item) => item.dataset[key] === previous[key])
      ?.focus({ preventScroll: true });
  }
  return counts;
}

function renderCostSummary() {
  const el = document.getElementById("cost-summary");
  const summary = summarizeCosts(esimData, {
    getCycleDays: cycleDays,
    rates: ratesSnapshot?.rates,
  });
  if (!summary.annual.byCurrency.size && !summary.spent.byCurrency.size) {
    el.classList.add("hidden");
    el.replaceChildren();
    return;
  }
  const fmt = (bucket) => {
    const items = `<span class="font-mono font-semibold tabular-nums">${[
      ...bucket.byCurrency.entries(),
    ]
      .map(([cur, val]) => `${escapeHTML(cur)} ${Number(val.toFixed(2))}`)
      .join(" + ")}</span>`;
    if (!ratesSnapshot || bucket.totalCny === null) return items;
    const unmappedNote = bucket.unmapped.length
      ? `，未含 ${bucket.unmapped.map(escapeHTML).join("、")}`
      : "";
    return `${items} <span class="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100/80 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-semibold tabular-nums">折合 CNY ¥${bucket.totalCny}${unmappedNote}</span>`;
  };
  const parts = [];
  if (summary.annual.byCurrency.size)
    parts.push(
      `<span class="inline-flex flex-wrap items-center gap-1.5"><i class="fa-solid fa-coins text-amber-500"></i><strong class="text-slate-600 dark:text-slate-300">预估年保号成本：</strong>${fmt(summary.annual)}</span>`,
    );
  if (summary.spent.byCurrency.size)
    parts.push(
      `<span class="inline-flex flex-wrap items-center gap-1.5"><i class="fa-solid fa-receipt text-indigo-500 dark:text-indigo-400"></i><strong class="text-slate-600 dark:text-slate-300">已记录续期支出：</strong>${fmt(summary.spent)}</span>`,
    );
  parts.push(
    `<button type="button" data-open-rates class="ml-auto inline-flex items-center gap-1.5 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-300 font-semibold px-3 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-700 transition-colors shadow-sm"><i class="fa-solid fa-sliders"></i>汇率设置</button>`,
  );
  el.innerHTML = parts.join("");
  el.querySelector("[data-open-rates]").disabled = !ratesSnapshot;
  el.classList.remove("hidden");
}

// Limit layout reads and animations to the first few rows, even for large imports.
function replaceCardList(container, nodes) {
  if (typeof container.animate !== "function" || reduceMotion()) {
    container.replaceChildren(...nodes);
    return;
  }
  const moving = nodes.slice(0, 12);
  const oldPositions = new Map();
  for (const card of moving) {
    if (card.parentElement === container)
      oldPositions.set(card, card.getBoundingClientRect());
    for (const animation of card.getAnimations?.() || [])
      if (animation.id === "card-move") animation.cancel();
  }
  container.replaceChildren(...nodes);
  const positions = moving.map((card) => card.getBoundingClientRect());
  moving.forEach((card, index) => {
    const to = positions[index];
    if (to.top > window.innerHeight || to.bottom < 0) return;
    const from = oldPositions.get(card);
    const x = from ? from.left - to.left : 0;
    const y = from ? from.top - to.top : 12;
    if (from && Math.abs(x) < 1 && Math.abs(y) < 1) return;
    // Large jumps and newly revealed cards fade up in place.
    const slide = from && Math.abs(y) <= to.height + 40;
    card.animate(
      [
        {
          translate: slide ? `${x}px ${y}px` : "0 12px",
          opacity: slide ? 1 : 0,
        },
        { translate: "0 0", opacity: 1 },
      ],
      {
        id: "card-move",
        duration: 380,
        easing: "cubic-bezier(.2,.8,.2,1)",
        delay: slide ? 0 : index * 24,
        fill: "backwards",
      },
    );
  });
}

function renderCards(esims) {
  const container = document.getElementById("esim-container");

  updateCurrentDate();
  renderCostSummary();

  // Keep filtered-out cards reusable, but release deleted cards and old sessions.
  const liveIds = new Set(esimData.map((sim) => sim.id));
  for (const id of cardRenderCache.keys())
    if (!liveIds.has(id)) cardRenderCache.delete(id);

  const today = todayString();

  if (esims.length === 0) {
    const empty = !esimData.length;
    container.innerHTML = `
      <div class="empty-state glass-panel col-span-full">
        <i class="fa-solid fa-${empty ? "sim-card" : "magnifying-glass"}" aria-hidden="true"></i>
        <h3>${empty ? "添加你的第一张号卡" : "没有匹配的号码记录"}</h3>
        <p>${empty ? "记录到期日期和保号周期，及时收到续期提醒。" : "试试其他关键词或筛选条件。"}</p>
        <button type="button" class="lens" data-action="${empty ? "add" : "reset"}">
          ${empty ? "添加号码" : "清除搜索和筛选"}
        </button>
      </div>`;
    updateSelectedCount();
    return;
  }

  // 排序
  const sorted = sortEsims(esims);

  const cardNodes = [];

  sorted.forEach((sim) => {
    const noRenewal = sim.noRenewal === true;
    const archived = sim.archived === true;
    const trackExpiry = !noRenewal && !archived;
    const diffDays = trackExpiry ? daysBetween(today, sim.expireDate) : 0;
    const reminderDays = sim.reminderDays ?? 15;

    let statusColor = "bg-gradient-to-r from-emerald-400 to-teal-500";
    let statusText = "状态安全";
    let badgeClass =
      "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/70";
    let icon = "fa-circle-check text-emerald-500";

    if (archived) {
      statusColor = "bg-slate-400";
      statusText = "已归档";
      badgeClass =
        "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700";
      icon = "fa-box-archive text-slate-400";
    } else if (noRenewal) {
      statusText = "无需保号";
      badgeClass =
        "bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border-teal-200/80 dark:border-teal-800/70";
      icon = "fa-infinity text-teal-500";
    } else if (diffDays <= 0) {
      statusColor = "bg-rose-600";
      statusText = diffDays === 0 ? "今日到期" : "已过期";
      badgeClass =
        "bg-rose-100 dark:bg-rose-950/90 text-rose-800 dark:text-rose-200 border-rose-300/80 dark:border-rose-800";
      icon = "fa-circle-exclamation text-rose-600 dark:text-rose-400";
    } else if (diffDays <= reminderDays) {
      statusColor = "bg-gradient-to-r from-rose-500 to-orange-500";
      statusText = "即将过期";
      badgeClass =
        "bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/70";
      icon = "fa-triangle-exclamation text-rose-500";
    } else if (diffDays <= reminderDays * 3) {
      statusColor = "bg-gradient-to-r from-amber-400 to-orange-400";
      statusText = "建议关注";
      badgeClass =
        "bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/70";
      icon = "fa-bell text-amber-500";
    }

    const percent = trackExpiry
      ? Math.min(Math.max((diffDays / cycleDays(sim)) * 100, 0), 100)
      : 0;
    const flagEmoji = getCountryFlag(sim.number);

    // 备注/保号规则区域
    const remarkHTML = sim.remark
      ? `<div class="bg-blue-50/55 dark:bg-blue-950/30 rounded-xl px-3 py-2 mb-3 text-xs text-slate-600 dark:text-slate-300 border border-blue-100/80 dark:border-blue-900/50 break-words leading-relaxed"><i class="fa-regular fa-comment-dots mr-1.5 text-blue-500 dark:text-sky-400"></i>${escapeHTML(sim.remark)}</div>`
      : "";

    const accountHTML = sim.account
      ? `<div class="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 mb-2.5 bg-slate-50/80 dark:bg-slate-800/60 rounded-xl px-3 py-1.5 border border-slate-200/60 dark:border-slate-700/60"><span class="truncate"><i class="fa-regular fa-user mr-1.5 text-slate-400"></i>${escapeHTML(sim.account)}</span><button type="button" data-action="copy" data-copy-text="${escapeHTML(sim.account)}" class="text-slate-400 hover:text-blue-600 dark:hover:text-sky-400 flex-shrink-0 transition-colors" title="复制账号/载体" aria-label="复制账号/载体"><i class="fa-regular fa-copy"></i></button></div>`
      : "";

    const metaChips = [];
    if (sim.balance)
      metaChips.push(
        `<span class="bg-emerald-50/90 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 px-2 py-0.5 rounded-md tabular-nums">余额: ${escapeHTML(sim.balance)}</span>`,
      );
    if (sim.renewCost != null)
      metaChips.push(
        `<span class="bg-indigo-50/90 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 px-2 py-0.5 rounded-md tabular-nums">每次: ${escapeHTML(sim.renewCost)}${sim.renewCurrency ? " " + escapeHTML(sim.renewCurrency) : ""}</span>`,
      );
    for (const tag of sim.tags || [])
      metaChips.push(
        `<span class="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700 px-2 py-0.5 rounded-md"># ${escapeHTML(tag)}</span>`,
      );
    const metaHTML = metaChips.length
      ? `<div class="meta-chips flex flex-wrap gap-1.5 mb-3 text-xs font-medium">${metaChips.join("")}</div>`
      : "";

    const renewalHistoryCount = Array.isArray(sim.renewalHistory)
      ? sim.renewalHistory.length
      : 0;
    const renewalHistoryCounter = renewalHistoryCount
      ? `<span class="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-violet-600 text-white text-[9px] font-bold flex items-center justify-center shadow-sm">${renewalHistoryCount}</span>`
      : "";

    // 自动延期、静音与自定义提醒天数微标签
    const statusSubBadges = [];
    if (!noRenewal && !archived && sim.autoRenew)
      statusSubBadges.push(
        '<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60 whitespace-nowrap"><i class="fa-solid fa-arrows-rotate mr-0.5"></i>自动延期</span>',
      );
    if (!noRenewal && !archived && sim.muteReminders)
      statusSubBadges.push(
        '<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60 whitespace-nowrap"><i class="fa-solid fa-bell-slash mr-0.5"></i>已静音</span>',
      );
    if (!noRenewal && reminderDays !== 15)
      statusSubBadges.push(
        `<span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50/90 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60 whitespace-nowrap">提前${escapeHTML(reminderDays)}天提醒</span>`,
      );

    // 周期显示
    const cycleUnit = sim.cycleUnit || "day";
    const cycleLabel = noRenewal
      ? "无需保号"
      : sim.cycle
        ? sim.cycle + " " + getCycleUnitLabel(cycleUnit)
        : "-";
    const brand = PHONE_CARDS.find((card) => card.id === sim.brandId);
    const brandHTML = brand
      ? `<p class="brand-line text-xs mt-0.5 truncate">${escapeHTML(brand.region)} · ${escapeHTML(brand.name)}</p>`
      : "";

    // 批量模式复选框
    const isSelected = selectedIds.has(sim.id);
    const checkboxHTML = `<label class="card-checkbox">
            <input type="checkbox" class="card-select-input w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer" ${isSelected ? "checked" : ""} data-select-id="${escapeHTML(sim.id)}" aria-label="选择 ${escapeHTML(sim.name)}">
        </label>`;

    const timingHTML = noRenewal
      ? `<div class="flex items-center justify-between text-xs py-1">
           <span class="font-semibold text-teal-700 dark:text-teal-300"><i class="fa-solid fa-circle-check mr-1.5 text-teal-500"></i>无需设置保号期限</span>
           ${sim.startDate ? `<span class="text-slate-400 font-mono tabular-nums">启用: ${escapeHTML(sim.startDate)}</span>` : ""}
         </div>`
      : archived
        ? `<div class="flex items-center justify-between text-xs py-1 text-slate-500 dark:text-slate-400">
             <span><i class="fa-solid fa-box-archive mr-1.5 text-slate-400"></i>卡片已归档停用</span>
             <span class="font-mono tabular-nums">到期日: ${escapeHTML(sim.expireDate)}</span>
           </div>`
        : `<div class="flex justify-between items-baseline text-xs mb-1.5">
             <span class="text-slate-500 dark:text-slate-400 font-medium">剩余时间</span>
             <span class="remaining font-bold tabular-nums ${diffDays <= reminderDays ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"}">${diffDays < 0 ? "0" : diffDays} <span class="text-xs font-sans font-semibold">天</span></span>
           </div>
           <div class="progress-track">
             <div class="${statusColor} h-full rounded-full" style="width: ${percent}%"></div>
           </div>
           <div class="timing-details">
             <span><i class="fa-solid fa-arrows-rotate mr-1 text-slate-400"></i>周期: ${escapeHTML(cycleLabel)}</span>
             <span class="font-mono tabular-nums">到期日: ${escapeHTML(sim.expireDate)}</span>
           </div>`;

    const copyNumberBtn = sim.number
      ? `<button type="button" data-action="copy" data-copy-text="${escapeHTML(sim.number)}" class="text-slate-400 hover:text-blue-600 dark:hover:text-sky-400 flex-shrink-0 transition-colors ml-0.5" title="复制号码" aria-label="复制号码"><i class="fa-regular fa-copy text-xs"></i></button>`
      : "";

    const subBadgesHTML = statusSubBadges.length
      ? `<div class="flex flex-wrap gap-1.5 mb-2.5">${statusSubBadges.join("")}</div>`
      : "";

    const cardHTML = `
            <div class="glass-card sim-card relative flex flex-col h-full" data-id="${escapeHTML(sim.id)}">
                ${checkboxHTML}

                <div class="p-5 flex flex-col flex-1">
                    <!-- 顶部标题与状态胶囊 -->
                    <div class="flex items-start justify-between gap-2.5 mb-3 ${batchMode ? "pl-6" : ""}">
                        <div class="min-w-0 flex-1">
                            <h2 class="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate leading-snug" title="${escapeHTML(sim.name)}">${escapeHTML(sim.name)}</h2>
                            ${brandHTML}
                        </div>
                        <span class="px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap flex-shrink-0 inline-flex items-center gap-1 ${badgeClass}">
                            <i class="fa-solid ${icon}"></i>${statusText}
                        </span>
                    </div>

                    <!-- 号码胶囊栏 -->
                    <div class="mb-2.5">
                        <div class="number-line">
                            ${flagEmoji}
                            <span class="font-mono text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 truncate">${escapeHTML(sim.number || "未登记号码")}</span>
                            ${copyNumberBtn}
                        </div>
                    </div>

                    ${subBadgesHTML}
                    ${accountHTML}
                    ${metaHTML}
                    ${remarkHTML}

                    <!-- 底部进度与操作栏 -->
                    <div class="mt-auto pt-3 border-t border-slate-100 dark:border-slate-700/60">
                        ${timingHTML}
                        <div class="card-actions">
                            <div>
                                ${
                                  noRenewal
                                    ? '<span class="text-[11px] text-slate-400 dark:text-slate-500 font-medium">长期免保号卡片</span>'
                                    : `<button data-action="renew" data-card-id="${escapeHTML(sim.id)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/70 hover:bg-blue-600 dark:hover:bg-blue-600 text-blue-600 dark:text-sky-400 hover:text-white text-xs font-semibold transition-colors" title="续期">
                                        <i class="fa-solid fa-rotate-right text-[11px]"></i> 续期
                                    </button>`
                                }
                            </div>
                            <div class="flex items-center gap-1">
                                <button data-action="edit" data-card-id="${escapeHTML(sim.id)}" class="w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors" title="编辑卡片资料" aria-label="编辑卡片资料">
                                    <i class="fa-solid fa-pen text-xs"></i>
                                </button>
                                <button data-action="history" data-card-id="${escapeHTML(sim.id)}" class="relative w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/50 flex items-center justify-center transition-colors" title="查看续期记录（${renewalHistoryCount}）" aria-label="查看续期记录（${renewalHistoryCount}）">
                                    <i class="fa-solid fa-clock-rotate-left text-xs"></i>
                                    ${renewalHistoryCounter}
                                </button>
                                <button data-action="delete" data-card-id="${escapeHTML(sim.id)}" class="w-8 h-8 rounded-lg text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center transition-colors" title="删除号码" aria-label="删除号码">
                                    <i class="fa-solid fa-trash-can text-xs"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    let cached = cardRenderCache.get(sim.id);
    if (!cached || cached.html !== cardHTML) {
      const template = document.createElement("template");
      template.innerHTML = cardHTML;
      cached = { html: cardHTML, node: template.content.firstElementChild };
      cardRenderCache.set(sim.id, cached);
    }
    // Selection can change directly through a checkbox without rebuilding HTML.
    cached.node.classList.toggle("card-selected", isSelected);
    cached.node.querySelector(".card-select-input").checked = isSelected;
    cardNodes.push(cached.node);
  });

  // An unchanged filter result should not disturb focus or trigger layout again.
  if (
    container.children.length !== cardNodes.length ||
    cardNodes.some((node, index) => container.children[index] !== node)
  )
    replaceCardList(container, cardNodes);

  updateSelectedCount();
}

// Commas normally separate tags. Escape literal commas and backslashes so
// imported tags remain editable without changing their boundaries.
function formatTags(tags) {
  return tags.map((tag) => tag.replace(/[\\,，]/g, "\\$&")).join(", ");
}

function parseTags(text) {
  return (text.match(/(?:\\[\\,，]|[^,，])+/g) || [])
    .map((tag) => tag.replace(/\\([\\,，])/g, "$1").trim())
    .filter(Boolean);
}

async function submitForm(e) {
  e.preventDefault();
  const target = formTarget;
  const generation = sessionGeneration;
  const btn = document.getElementById("submitBtn");
  if (!target || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = "保存中...";
  const tagsText = document.getElementById("simTags").value;
  const remark = document.getElementById("simRemark").value;
  const renewCostRaw = document.getElementById("simRenewCost").value;
  const payload = {
    brandId: document.getElementById("simBrand").value,
    // Submit what the form shows: brand changes and the stored card both set it.
    noRenewal: formNoRenewal,
    archived: document.getElementById("simArchived").checked,
    muteReminders:
      document.getElementById("simMuteReminders").checked &&
      !document.getElementById("simMuteReminders").disabled,
    name: document.getElementById("simName").value,
    number: document.getElementById("simNumber").value,
    account: document.getElementById("simAccount").value,
    balance: document.getElementById("simBalance").value,
    renewCost: renewCostRaw === "" ? null : Number(renewCostRaw),
    renewCurrency: simCurrencyPicker.value,
    ...(tagsText !== target.tagsText ? { tags: parseTags(tagsText) } : {}),
    startDate: document.getElementById("simStartDate").value || null,
    expireDate: document.getElementById("simExpire").value || null,
    cycle:
      document.getElementById("simCycle").value === ""
        ? null
        : Number(document.getElementById("simCycle").value),
    cycleUnit: document.getElementById("simCycleUnit").value,
    reminderDays:
      document.getElementById("simReminderDays").value === ""
        ? 15
        : Number(document.getElementById("simReminderDays").value),
    ...(remark !== target.remark ? { remark } : {}),
    autoRenew:
      document.getElementById("simAutoRenew").checked &&
      !document.getElementById("simAutoRenew").disabled,
    ...(target.card ? { id: target.card.id } : {}),
  };
  try {
    await mutate(
      WORKER_API_URL,
      target.card ? "PUT" : "POST",
      payload,
      target.card ? editingRevision : dataRevision,
    );
    if (generation !== sessionGeneration) return;
    if (formTarget === target) closeModal();
    await fetchEsimData();
    // A different draft opened while this write was in flight. It can use
    // the new revision only if its own stored record has not changed.
    if (generation === sessionGeneration && formTarget?.card && dataRevision) {
      const current = esimData.find((sim) => sim.id === formTarget.card.id);
      if (JSON.stringify(current) === JSON.stringify(formTarget.card))
        editingRevision = dataRevision;
    }
  } catch (e) {
    if (generation === sessionGeneration) alert(e.message);
  } finally {
    if (generation === sessionGeneration) {
      btn.textContent = "保存并监控";
      btn.disabled = false;
    }
  }
}

function openRenewModal(id) {
  const sim = esimData.find((s) => s.id === id);
  if (!sim) return;
  renewTarget = { ...sim, isBatch: false, revision: dataRevision };
  document.getElementById("renewSimInfo").textContent =
    sim.name + " | 周期: " + sim.cycle + " " + getCycleUnitLabel(sim.cycleUnit);
  document.getElementById("renewBatchPreview").classList.add("hidden");
  document.getElementById("renewCostBox").classList.remove("hidden");
  document.getElementById("renewCostInput").value = sim.renewCost ?? "";
  renewalCurrencyPicker.reset(sim.renewCurrency ?? "");
  document.querySelector(
    'input[name="renewMode"][value="fromExpiry"]',
  ).checked = true;
  updateRenewPreview();
  showDialog("renewModal");
}

function openBatchRenewModal(selected, visible) {
  renewTarget = {
    isBatch: true,
    cards: selected,
    ids: selected.map((s) => s.id),
    visibleIds: visible.map((s) => s.id),
    revision: dataRevision,
  };
  document.getElementById("renewSimInfo").textContent =
    `批量续期已选中的 ${selected.length} 张卡片`;
  document.getElementById("renewPreviewExpiry").textContent =
    "将按各卡原到期日顺延一个周期";
  document.getElementById("renewPreviewToday").textContent =
    "将按今天日期重新计算一个周期";
  document.getElementById("renewCostBox").classList.add("hidden");
  document.querySelector(
    'input[name="renewMode"][value="fromExpiry"]',
  ).checked = true;
  updateRenewPreview();
  showDialog("renewModal");
}

function updateRenewPreview() {
  if (!renewTarget) return false;
  const mode = document.querySelector('input[name="renewMode"]:checked').value;
  const today = todayString();
  let valid = true;
  function preview(card, method) {
    const base = method === "fromExpiry" ? card.expireDate : today;
    try {
      const date = addCalendarCycle(base, card.cycle, card.cycleUnit);
      return renewTarget.isBatch ? date : "新到期日：" + date;
    } catch (e) {
      if (mode === method) valid = false;
      return "无法计算新到期日：" + e.message;
    }
  }
  if (!renewTarget.isBatch) {
    document.getElementById("renewPreviewExpiry").textContent = preview(
      renewTarget,
      "fromExpiry",
    );
    document.getElementById("renewPreviewToday").textContent = preview(
      renewTarget,
      "fromToday",
    );
  } else {
    const box = document.getElementById("renewBatchPreview");
    box.innerHTML = renewTarget.cards
      .map((card) => {
        const next = preview(card, mode);
        return `<div class="flex justify-between gap-2"><span class="font-semibold text-slate-700 dark:text-slate-200 truncate">${escapeHTML(card.name)}</span><span class="text-blue-600 dark:text-sky-400 font-mono tabular-nums flex-shrink-0">${escapeHTML(card.expireDate)} → ${escapeHTML(next)}</span></div>`;
      })
      .join("");
    box.classList.remove("hidden");
  }
  document.getElementById("confirmRenewBtn").disabled =
    !valid || !!renewTarget.saving;
  return valid;
}

function closeRenewModal() {
  hideDialog("renewModal");
  renewTarget = null;
}

async function confirmRenew() {
  const target = renewTarget;
  if (!target || target.saving || !updateRenewPreview()) return;
  const generation = sessionGeneration;
  const mode = document.querySelector('input[name="renewMode"]:checked').value;
  const btn = document.getElementById("confirmRenewBtn");
  target.saving = true;
  btn.disabled = true;
  try {
    if (target.isBatch) {
      await mutate(
        WORKER_API_URL + "/batch",
        "PUT",
        {
          ids: target.ids,
          renewMode: mode,
        },
        target.revision,
      );
    } else {
      const costInput = document.getElementById("renewCostInput");
      if (
        !costInput.reportValidity() ||
        !renewalCurrencyPicker.reportValidity()
      )
        return;
      const costRaw = costInput.value;
      await mutate(
        WORKER_API_URL,
        "PUT",
        {
          id: target.id,
          renewMode: mode,
          ...(costRaw !== "" || target.renewCost != null
            ? {
                renewCost: costRaw === "" ? null : Number(costRaw),
                renewCurrency: renewalCurrencyPicker.value,
              }
            : {}),
        },
        target.revision,
      );
    }
    if (generation !== sessionGeneration) return;
    if (target.isBatch)
      target.visibleIds.forEach((id) => selectedIds.delete(id));
    if (renewTarget === target) closeRenewModal();
    await fetchEsimData();
  } catch (e) {
    if (generation === sessionGeneration) alert(e.message);
  } finally {
    target.saving = false;
    if (renewTarget === target) updateRenewPreview();
  }
}

function formatRenewalTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "-";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function openRenewalHistory(id) {
  const sim = esimData.find((item) => item.id === id);
  if (!sim) return;
  renewalHistoryTarget = { id, revision: dataRevision };
  const history = Array.isArray(sim.renewalHistory)
    ? [...sim.renewalHistory].reverse()
    : [];
  const sourceLabels = {
    manual: "手动续期",
    batch: "批量续期",
    auto: "自动延期",
    telegram: "TG 按钮续期",
  };
  const modeLabels = {
    fromExpiry: "基于原到期日",
    fromToday: "基于续期当天",
  };
  document.getElementById("renewalHistoryTitle").textContent =
    sim.name + " · 续期记录";
  document.getElementById("renewalHistorySummary").textContent = history.length
    ? `共 ${history.length} 条续期记录，最多保留最近 20 条`
    : "尚无续期记录";
  document.getElementById("renewalHistoryList").innerHTML = history.length
    ? history
        .map(
          (record, index) => `
            <article class="relative pl-8 pb-5 last:pb-0">
              <span class="absolute left-1 top-1.5 w-3 h-3 rounded-full bg-violet-500 ring-4 ring-violet-100 dark:ring-violet-950"></span>
              <span class="absolute left-[9px] top-5 bottom-0 w-px bg-violet-100 dark:bg-violet-900/60 ${index === history.length - 1 ? "hidden" : ""}"></span>
              <div class="rounded-2xl border border-violet-100 dark:border-violet-900/60 bg-violet-50/50 dark:bg-violet-950/30 p-4">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <span class="text-xs font-bold text-violet-700 dark:text-violet-300 bg-white dark:bg-slate-800 border border-violet-100 dark:border-violet-800/70 rounded-full px-2.5 py-0.5">${escapeHTML(sourceLabels[record.source] || record.source)}</span>
                  <time class="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">${escapeHTML(formatRenewalTimestamp(record.renewedAt))}</time>
                </div>
                <div class="flex items-center gap-2 text-sm font-mono font-semibold text-slate-800 dark:text-slate-100 break-all tabular-nums">
                  <span>${escapeHTML(record.previousExpireDate)}</span>
                  <i class="fa-solid fa-arrow-right text-violet-400 text-xs"></i>
                  <span class="text-violet-700 dark:text-violet-300">${escapeHTML(record.newExpireDate)}</span>
                </div>
                <p class="mt-2 text-xs text-slate-500 dark:text-slate-400">${escapeHTML(modeLabels[record.mode] || record.mode)} · 周期 ${escapeHTML(record.cycle)} ${escapeHTML(getCycleUnitLabel(record.cycleUnit))}${record.source !== "auto" && record.cost != null ? ` · 花费 ${escapeHTML(record.cost)}${record.currency ? " " + escapeHTML(record.currency) : ""}` : ""}</p>
                ${
                  index === 0 &&
                  !sim.noRenewal &&
                  sim.expireDate === record.newExpireDate
                    ? `<div class="mt-3 pt-2.5 border-t border-violet-100 dark:border-violet-900/50 flex justify-end"><button type="button" data-undo-renew="${escapeHTML(sim.id)}" class="text-xs font-semibold text-amber-700 dark:text-amber-300 hover:text-amber-900 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 px-3 py-1 rounded-lg border border-amber-200 dark:border-amber-800 transition-colors"><i class="fa-solid fa-rotate-left mr-1"></i>撤销此次续期</button></div>`
                    : ""
                }
              </div>
            </article>`,
        )
        .join("")
    : `<div class="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-10 text-center text-slate-500 dark:text-slate-400">
         <i class="fa-regular fa-clock text-3xl text-slate-300 dark:text-slate-600 mb-3"></i>
         <p class="font-semibold text-slate-700 dark:text-slate-200 text-sm">还没有续期记录</p>
         <p class="text-xs mt-1">完成手动、批量或自动续期后会显示在这里</p>
       </div>`;
  showDialog("renewalHistoryModal");
}

async function undoLastRenewal(id) {
  const target = renewalHistoryTarget;
  if (!target || target.id !== id) return;
  if (target.revision !== dataRevision)
    return alert("续期记录已更新，请关闭后重新打开。");
  if (!confirm("确定撤销最近一次续期并恢复原到期日？")) return;
  const generation = sessionGeneration;
  try {
    await mutate(
      WORKER_API_URL,
      "PUT",
      { id, undoRenew: true },
      target.revision,
    );
    if (generation !== sessionGeneration) return;
    if (renewalHistoryTarget === target) closeRenewalHistoryModal();
    await fetchEsimData();
  } catch (e) {
    if (renewalHistoryTarget === target) alert(e.message);
  }
}

function closeRenewalHistoryModal() {
  renewalHistoryTarget = null;
  hideDialog("renewalHistoryModal");
}
async function deleteEsim(id) {
  if (!confirm("确定删除这个号码记录？")) return;
  try {
    await mutate(WORKER_API_URL, "DELETE", { id });
    await fetchEsimData();
  } catch (e) {
    alert(e.message);
  }
}

function shouldUseInitialCycle(preset, cycle, unit, cycleWasEdited) {
  if (!preset?.initialCycle || cycleWasEdited) return false;
  if (cycle !== preset.cycle || unit !== preset.unit) return false;
  const editingCard = formTarget?.card;
  if (!editingCard || editingCard.brandId !== preset.id) return true;
  if (editingCard.renewalHistory?.length) return false;
  if (editingCard.startDate && editingCard.expireDate) {
    try {
      return (
        editingCard.expireDate ===
        addCalendarCycle(
          editingCard.startDate,
          preset.initialCycle,
          preset.initialUnit,
        )
      );
    } catch {
      return false;
    }
  }
  return false;
}

function autoCalcExpireDate(trigger) {
  if (formNoRenewal) return;
  const cycle = Number(document.getElementById("simCycle").value);
  const unit = document.getElementById("simCycleUnit").value;
  const startInput = document.getElementById("simStartDate");
  const start = startInput.value;
  if (!start && !startInput.required) {
    document.getElementById("expireHint").textContent =
      "未填写开始日期，请手动核对或修改到期日。";
    return;
  }
  const preset = selectedPhoneCard();
  const cycleWasEdited = ["simCycle", "simCycleUnit"].includes(
    trigger?.target?.id,
  );
  const useInitial = shouldUseInitialCycle(preset, cycle, unit, cycleWasEdited);
  try {
    document.getElementById("simExpire").value = addCalendarCycle(
      start,
      useInitial ? preset.initialCycle : cycle,
      useInitial ? preset.initialUnit : unit,
    );
    document.getElementById("expireHint").textContent = useInitial
      ? "初始有效期按 4 年计算，后续按每年续期。"
      : "已按日历计算，月末取目标月最后一天。";
  } catch {
    document.getElementById("expireHint").textContent =
      "请填写有效的开始日期和正整数周期。";
  }
}

function selectedPhoneCard() {
  return PHONE_CARDS.find(
    (card) => card.id === document.getElementById("simBrand").value,
  );
}

function setNoRenewalFields(noRenewal) {
  formNoRenewal = noRenewal;
  for (const id of [
    "simCycleGroup",
    "simExpireGroup",
    "simReminderGroup",
    "simAutoRenewGroup",
    "simMuteGroup",
  ])
    document.getElementById(id).classList.toggle("hidden", noRenewal);
  document.getElementById("simCycle").required = !noRenewal;
  document.getElementById("simExpire").required = !noRenewal;
  document.getElementById("simAutoRenew").disabled = noRenewal;
  document.getElementById("simMuteReminders").disabled = noRenewal;
  if (noRenewal) {
    document.getElementById("simCycle").value = "";
    document.getElementById("simExpire").value = "";
    document.getElementById("simAutoRenew").checked = false;
    document.getElementById("simMuteReminders").checked = false;
  }
}

function updatePhoneCardHint() {
  const preset = selectedPhoneCard();
  const hint = document.getElementById("simBrandHint");
  const source = document.getElementById("simBrandSource");
  hint.textContent = preset
    ? preset.rule +
      (!preset.cycle && !preset.noRenewal ? " 请手动填写保号周期。" : "")
    : "选择后填入名称、保号周期和规则；可自行调整。";
  source.classList.toggle("hidden", !preset);
  if (preset) source.href = preset.sourceUrl;
  else source.removeAttribute("href");
  setNoRenewalFields(!!preset?.noRenewal);
}

function applyPhoneCardPreset() {
  const preset = selectedPhoneCard();
  document.getElementById("simBrandSearch").value = "";
  populatePhoneCards();
  const name = document.getElementById("simName");
  const previous = PHONE_CARDS.find(
    (card) => card.id === name.dataset.presetBrand,
  );
  if (preset && (!name.value || name.value === previous?.name))
    name.value = preset.name;
  name.dataset.presetBrand = preset?.id || "";
  updatePhoneCardHint();
  if (!preset) return;
  document.getElementById("simRemark").value = preset.rule;
  document.getElementById("simCycle").value = preset.cycle ?? "";
  document.getElementById("simCycleUnit").value = preset.unit || "day";
  document.getElementById("simExpire").value = "";
  document.getElementById("expireHint").textContent = "";
  if (preset.cycle) autoCalcExpireDate();
}

function normalizePhoneCardSearch(value) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

function populatePhoneCards(
  query = "",
  preservedId = document.getElementById("simBrand").value,
) {
  const select = document.getElementById("simBrand");
  const selectedId = preservedId;
  const search = normalizePhoneCardSearch(query);
  const matches = PHONE_CARDS.filter((card) =>
    normalizePhoneCardSearch(card.region + card.name).includes(search),
  );
  const visibleCards = PHONE_CARDS.filter(
    (card) => matches.includes(card) || card.id === selectedId,
  );
  const custom = document.createElement("option");
  custom.value = "";
  custom.textContent = "自定义 / 未列出";
  select.replaceChildren(custom);
  if (selectedId && !PHONE_CARDS.some((card) => card.id === selectedId)) {
    const saved = document.createElement("option");
    saved.value = selectedId;
    saved.textContent = `已保存品牌（${selectedId}）`;
    select.append(saved);
  }
  const groups = new Map();
  for (const card of visibleCards) {
    let group = groups.get(card.region);
    if (!group) {
      group = document.createElement("optgroup");
      group.label = card.region;
      select.append(group);
      groups.set(card.region, group);
    }
    const option = document.createElement("option");
    option.value = card.id;
    option.textContent = card.name;
    option.dataset.noRenewal = String(!!card.noRenewal);
    group.append(option);
  }
  select.value = selectedId;
  const status = document.getElementById("simBrandSearchStatus");
  status.textContent = search
    ? matches.length
      ? `找到 ${matches.length} 个品牌${selectedId && !matches.some((card) => card.id === selectedId) ? "；当前已选品牌仍保留" : ""}`
      : "没有匹配的品牌；可选择“自定义 / 未列出”"
    : "";
}

// Older browser locale data may not yet name recently introduced ISO codes.
const CURRENCY_NAME_FALLBACKS = {
  SLE: ["塞拉利昂新利昂", "Sierra Leonean leone"],
  VED: ["委内瑞拉主权玻利瓦尔", "Venezuelan sovereign bolívar"],
  XAD: ["阿拉伯记账第纳尔", "Arab accounting dinar"],
  XCG: ["加勒比盾", "Caribbean guilder"],
  ZWG: ["津巴布韦金元", "Zimbabwe Gold"],
};
const CURRENCY_SEARCH_ALIASES = {
  CNY: "RMB Renminbi",
  HKD: "港币 港幣",
  JPY: "日币 日幣 日元",
  KRW: "韩币 韓幣",
  USD: "美金",
};
const CUSTOM_CURRENCY_CHOICE = "__custom_currency__";

function currencySearchKey(value) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

function buildCurrencyChoices() {
  const names = (locale) =>
    typeof Intl.DisplayNames === "function"
      ? new Intl.DisplayNames(locale, { type: "currency", fallback: "none" })
      : null;
  const zh = names("zh-CN");
  const en = names("en");
  return new Map(
    CURRENCY_CODES.map((code) => {
      const [zhFallback, enFallback] = CURRENCY_NAME_FALLBACKS[code] ?? [];
      const zhName = zh?.of(code) ?? zhFallback;
      const enName = en?.of(code) ?? enFallback;
      const name = zhName || enName;
      return [
        code,
        {
          label: name ? `${code} · ${name}` : code,
          keywords: currencySearchKey(
            [code, zhName, enName, CURRENCY_SEARCH_ALIASES[code]].join(" "),
          ),
        },
      ];
    }),
  );
}

function createCurrencyPicker(selectId, choices) {
  const select = document.getElementById(selectId);
  const picker = select.closest("[data-currency-picker]");
  const search = picker.querySelector("[data-currency-search]");
  const custom = picker.querySelector("[data-currency-custom]");
  const status = picker.querySelector("[data-currency-status]");

  function renderOptions(selected = select.value) {
    const terms = currencySearchKey(search.value)
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const options = [new Option("未指定币种", "")];
    let matches = 0;
    let retained = false;
    for (const [code, { label, keywords }] of choices) {
      const matchesQuery = terms.every((term) => keywords.includes(term));
      if (matchesQuery) matches++;
      else if (code === selected) retained = true;
      if (matchesQuery || code === selected)
        options.push(new Option(label, code));
    }
    options.push(new Option("自定义币种…", CUSTOM_CURRENCY_CHOICE));
    select.replaceChildren(...options);
    select.value = selected;
    status.textContent = !terms.length
      ? ""
      : matches
        ? `找到 ${matches} 个币种${retained ? "，保留当前选择" : ""}`
        : "没有匹配的币种，可选择「自定义币种」";
  }

  function updateCustomField() {
    const useCustom = select.value === CUSTOM_CURRENCY_CHOICE;
    custom.hidden = !useCustom;
    custom.disabled = !useCustom;
  }

  search.addEventListener("input", () => renderOptions());
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      select.focus();
    }
  });
  select.addEventListener("change", updateCustomField);

  return {
    reset(savedCurrency = "") {
      search.value = "";
      const saved = savedCurrency.trim();
      const code = saved.toUpperCase();
      const useCustom = !!saved && !choices.has(code);
      custom.value = useCustom ? saved : "";
      renderOptions(useCustom ? CUSTOM_CURRENCY_CHOICE : code);
      updateCustomField();
    },
    get value() {
      return select.value === CUSTOM_CURRENCY_CHOICE
        ? custom.value.trim()
        : select.value;
    },
    reportValidity() {
      return custom.reportValidity();
    },
  };
}

function getTodayStr() {
  return todayString();
}

function setStartDateField(startDate, isNew = false) {
  const input = document.getElementById("simStartDate");
  input.required = isNew || !!startDate;
  input.value = startDate || (isNew ? getTodayStr() : "");
  document.getElementById("simStartDateLabel").textContent = input.required
    ? "开始日期 (必填)"
    : "开始日期 (选填)";
  document.getElementById("simStartDateHint").textContent = isNew
    ? "默认为今天，可自行修改"
    : input.required
      ? "可自行修改"
      : "旧记录未填写，可保留空白";
}

function openModal() {
  formTarget = {};
  document.getElementById("modalTitle").innerHTML =
    '<i class="fa-solid fa-circle-plus text-blue-600"></i> 新增 eSIM';
  document.getElementById("addForm").reset();
  document.getElementById("simBrandSearch").value = "";
  populatePhoneCards();
  document.getElementById("simName").dataset.presetBrand = "";
  updatePhoneCardHint();
  setStartDateField(null, true);
  document.getElementById("simCycleUnit").value = "day";
  document.getElementById("simAutoRenew").checked = false;
  document.getElementById("simMuteReminders").checked = false;
  document.getElementById("simArchived").checked = false;
  document.getElementById("simReminderDays").value = "";
  document.getElementById("simAccount").value = "";
  document.getElementById("simTags").value = "";
  document.getElementById("simBalance").value = "";
  document.getElementById("simRenewCost").value = "";
  simCurrencyPicker.reset();
  document.getElementById("expireHint").innerHTML = "";

  showDialog("addModal");
}

function openEditModal(id) {
  const sim = esimData.find((s) => s.id === id);
  if (!sim) return;

  editingRevision = dataRevision;
  document.getElementById("modalTitle").innerHTML =
    '<i class="fa-solid fa-pen-to-square text-green-600"></i> 编辑 eSIM';

  document.getElementById("simBrandSearch").value = "";
  populatePhoneCards("", sim.brandId || "");
  document.getElementById("simName").value = sim.name || "";
  document.getElementById("simBrand").value = sim.brandId || "";
  document.getElementById("simName").dataset.presetBrand = sim.brandId || "";
  updatePhoneCardHint();
  document.getElementById("simNumber").value = sim.number || "";
  document.getElementById("simAccount").value = sim.account || "";
  document.getElementById("simTags").value = formatTags(sim.tags || []);
  document.getElementById("simBalance").value = sim.balance || "";
  document.getElementById("simRenewCost").value = sim.renewCost ?? "";
  simCurrencyPicker.reset(sim.renewCurrency ?? "");
  setStartDateField(sim.startDate);
  document.getElementById("simCycle").value = sim.cycle ?? "";
  document.getElementById("simCycleUnit").value = sim.cycleUnit || "day";
  document.getElementById("simRemark").value = sim.remark || "";
  // Capture the actual form values after browser newline normalization.
  formTarget = {
    card: sim,
    tagsText: document.getElementById("simTags").value,
    remark: document.getElementById("simRemark").value,
  };
  document.getElementById("simExpire").value = sim.expireDate || "";
  document.getElementById("simAutoRenew").checked = !!sim.autoRenew;
  document.getElementById("simMuteReminders").checked = !!sim.muteReminders;
  document.getElementById("simArchived").checked = !!sim.archived;
  document.getElementById("simReminderDays").value = sim.reminderDays ?? "";
  document.getElementById("expireHint").innerHTML = "";
  // The stored flag wins over the brand preset until the user picks a brand.
  setNoRenewalFields(!!sim.noRenewal);

  showDialog("addModal");
}

function closeModal() {
  formTarget = null;
  hideDialog("addModal");
}

function openExportModal() {
  document.getElementById("exportPassword").value = "";
  toggleBackupMenu(false);
  showDialog("exportModal");
}

function closeExportModal() {
  hideDialog("exportModal");
  document.getElementById("exportPassword").value = "";
}

function setImportBusy(busy) {
  const btn = document.getElementById("importBtn");
  btn.disabled = busy;
  btn.innerHTML = busy
    ? '<i class="fa-solid fa-spinner fa-spin mr-2"></i>导入中...'
    : IMPORT_BUTTON_LABEL;
}

function openImportModal() {
  importTarget = { revision: dataRevision };
  setImportBusy(false);
  document.getElementById("importFile").value = "";
  document.getElementById("importPassword").value = "";
  toggleBackupMenu(false);
  showDialog("importModal");
}

function closeImportModal() {
  importTarget = null;
  setImportBusy(false);
  hideDialog("importModal");
  document.getElementById("importPassword").value = "";
  document.getElementById("importFile").value = "";
}

function exportData() {
  if (CARD_WRITE_PATHS.has(pendingMutation))
    return alert("请等待保存完成后再导出备份。");
  if (!dataRevision) return alert("请先成功加载卡片列表，再导出备份。");
  const pwd = document.getElementById("exportPassword").value;
  if (!pwd) return alert("请输入加密密码！");

  const btn = document.getElementById("exportBtn");
  const originalHtml = btn.innerHTML;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i>处理中...';
  btn.disabled = true;

  try {
    const dataStr = JSON.stringify(esimData);
    const encrypted = CryptoJS.AES.encrypt(dataStr, pwd).toString();

    const exportObj = {
      version: "1.0",
      encrypted: true,
      data: encrypted,
    };
    const jsonStr = JSON.stringify(exportObj, null, 2);

    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const d = new Date();
    const dStr =
      d.getFullYear() +
      String(d.getMonth() + 1).padStart(2, "0") +
      String(d.getDate()).padStart(2, "0");
    a.download = "esim_backup_" + dStr + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    closeExportModal();
  } catch (e) {
    console.error(e);
    alert("导出失败：" + e.message);
  } finally {
    btn.innerHTML = originalHtml;
    btn.disabled = false;
  }
}

async function importData() {
  const target = importTarget;
  if (!target || document.getElementById("importBtn").disabled) return;
  if (!target.revision) return alert("请先成功加载卡片列表，再导入备份。");
  const generation = sessionGeneration;
  const fileInput = document.getElementById("importFile");
  const pwd = document.getElementById("importPassword").value;
  const mode = document.querySelector('input[name="importMode"]:checked').value;

  if (!fileInput.files || fileInput.files.length === 0)
    return alert("请选择备份文件！");
  if (!pwd) return alert("请输入解密密码！");

  setImportBusy(true);

  try {
    const file = fileInput.files[0];
    if (file.size > 12 * 1024 * 1024) throw new Error("备份文件超过 12 MB");
    const text = await file.text();
    // A closed or replaced dialog cannot submit its pending file.
    if (importTarget !== target) return;

    let importObj;
    try {
      importObj = JSON.parse(text);
    } catch (e) {
      throw new Error("无效的 JSON 备份文件！");
    }

    if (!importObj.encrypted || !importObj.data) {
      throw new Error("不是有效的加密备份文件！");
    }

    const encrypted = importObj.data;
    const bytes = CryptoJS.AES.decrypt(encrypted, pwd);
    const decryptedStr = bytes.toString(CryptoJS.enc.Utf8);
    if (!decryptedStr) throw new Error("密码错误，解密失败！");

    let parsed;
    try {
      parsed = JSON.parse(decryptedStr);
    } catch (e) {
      throw new Error("备份数据格式异常！");
    }

    if (!Array.isArray(parsed)) throw new Error("备份数据无效！");
    if (
      mode === "overwrite" &&
      !confirm(
        "将用备份中的 " +
          parsed.length +
          " 条记录替换当前 " +
          esimData.length +
          " 条记录，是否继续？",
      )
    )
      return;

    // 发送给后端
    await mutate(
      WORKER_API_URL + "/import",
      "POST",
      {
        mode,
        data: parsed,
      },
      target.revision,
    );

    if (generation !== sessionGeneration) return;
    if (importTarget === target) {
      alert("导入成功！");
      closeImportModal();
    }
    await fetchEsimData();
  } catch (e) {
    if (importTarget === target) {
      console.error(e);
      alert("错误: " + e.message);
    }
  } finally {
    if (importTarget === target) setImportBusy(false);
  }
}

// The rings use the same unfiltered totals as the status buttons.
function renderStats({ safe, warning, danger, all: total }) {
  const container = document.getElementById("stats-container");
  const stats = [
    { key: "safe", label: "安全卡片", icon: "shield", count: safe },
    { key: "warning", label: "建议关注", icon: "clock", count: warning },
    { key: "danger", label: "告警 / 过期", icon: "bell", count: danger },
  ];
  if (!container.childElementCount) {
    container.innerHTML = stats
      .map(
        ({ key, label, icon }) => `
      <button type="button" class="glass-card stat-card" data-status-filter="${key}">
        <span class="stat-info">
          <span class="stat-label">${label}</span>
          <span><strong class="text-3xl tabular-nums"></strong> 张</span>
        </span>
        <span class="stat-ring" aria-hidden="true">
          <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="5">
            <circle cx="32" cy="32" r="27" opacity=".14"/>
            <circle class="stat-arc" cx="32" cy="32" r="27" pathLength="100"
              stroke-dasharray="100" stroke-linecap="round" transform="rotate(-90 32 32)"/>
          </svg>
          <i class="fa-solid fa-${icon}"></i>
        </span>
      </button>`,
      )
      .join("");
  }
  stats.forEach(({ key, count }, index) => {
    const card = container.children[index];
    card.setAttribute("aria-pressed", String(statusFilter === key));
    const number = card.querySelector("strong");
    if (number.textContent !== String(count))
      number.textContent = String(count);
    const arc = card.querySelector(".stat-arc");
    arc.style.strokeDashoffset = total ? 100 - (100 * count) / total : 100;
    arc.style.opacity = count ? 1 : 0;
  });
}

const dialogFocus = new Map();
function showDialog(id) {
  const source = document.activeElement;
  dialogFocus.set(
    id,
    source?.closest("#backupMenu")
      ? document.getElementById("backupMenuBtn")
      : source,
  );
  const modal = document.getElementById(id);
  modal.inert = false;
  modal.classList.remove("hidden");
  modal.firstElementChild.scrollTop = 0;
  document.body.style.overflow = "hidden";
  for (const background of ["login-container", "main-container", "batchBar"])
    document.getElementById(background).inert = true;
  modal.querySelector("input,button,select,textarea")?.focus();
}
function hideDialog(id) {
  const modal = document.getElementById(id);
  modal.inert = true;
  modal.classList.add("hidden");
  if (!document.querySelector('[role="dialog"]:not(.hidden)')) {
    document.body.style.overflow = "";
    for (const background of ["login-container", "main-container", "batchBar"])
      document.getElementById(background).inert = false;
  }
  const target = dialogFocus.get(id);
  if (target?.isConnected && !target.closest(".hidden"))
    target.focus({ preventScroll: true });
  dialogFocus.delete(id);
}
function toggleBackupMenu(force) {
  const button = document.getElementById("backupMenuBtn");
  const open = force ?? button.getAttribute("aria-expanded") !== "true";
  button.setAttribute("aria-expanded", String(open));
  document.getElementById("backupMenu").classList.toggle("hidden", !open);
}
async function downloadQuarantine() {
  const generation = sessionGeneration;
  try {
    const response = await apiRequest(WORKER_API_URL + "/quarantine", {
      headers: getAuthHeaders(),
    });
    const records = await response.json();
    if (generation !== sessionGeneration) return;
    const blob = new Blob([JSON.stringify(records, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "esim-records-to-repair.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    if (generation === sessionGeneration) alert(e.message);
  }
}
async function retryNotifications() {
  try {
    await mutate(WORKER_API_URL + "/notifications/retry", "POST", {});
    await fetchEsimData();
  } catch (e) {
    alert(e.message);
  }
}
function setTelegramButtonsState(enabled) {
  telegramButtonsEnabled = enabled;
  const toggle = document.getElementById("telegramButtonsBtn");
  toggle.classList.remove("hidden");
  toggle.setAttribute("aria-pressed", String(enabled));
  const dot = document.getElementById("telegramButtonsDot");
  if (dot) {
    dot.className = enabled
      ? "w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/50"
      : "w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600";
  }
  document.getElementById("telegramButtonsLabel").textContent = enabled
    ? "关闭 TG 按钮续期"
    : "启用 TG 按钮续期";
}
async function openQuarantineModal() {
  const generation = sessionGeneration;
  try {
    const response = await apiRequest(WORKER_API_URL + "/quarantine", {
      headers: getAuthHeaders(),
    });
    const records = await response.json();
    if (generation !== sessionGeneration) return;
    quarantineItems = records;
    const list = document.getElementById("quarantineList");
    list.innerHTML = quarantineItems.length
      ? quarantineItems
          .map(
            (item, idx) => `
          <div class="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/30 p-3.5 text-xs">
            <div class="flex items-center justify-between gap-2 mb-2">
              <span class="font-bold text-amber-800 dark:text-amber-300">第 ${escapeHTML(item.index ?? idx + 1)} 条 · ${escapeHTML(item.error)}</span>
              ${
                item.raw && typeof item.raw === "object"
                  ? `<button type="button" data-repair-quarantine="${idx}" class="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 rounded-lg font-semibold transition-colors">填入表单修复</button>`
                  : ""
              }
            </div>
            <pre class="overflow-x-auto bg-white/90 dark:bg-slate-900/80 rounded-xl p-2.5 text-[11px] font-mono text-slate-700 dark:text-slate-300 border border-amber-100 dark:border-slate-800">${escapeHTML(JSON.stringify(item.raw, null, 2))}</pre>
          </div>`,
          )
          .join("")
      : '<p class="text-sm text-slate-500 dark:text-slate-400 text-center py-6">当前没有待修正记录</p>';
    showDialog("quarantineModal");
  } catch (e) {
    if (generation === sessionGeneration) alert(e.message);
  }
}

function closeQuarantineModal() {
  hideDialog("quarantineModal");
}

function repairQuarantineItem(idx) {
  const item = quarantineItems[idx];
  if (!item?.raw || typeof item.raw !== "object") return;
  const raw = item.raw;
  closeQuarantineModal();
  openModal();
  if (typeof raw.name === "string")
    document.getElementById("simName").value = raw.name;
  if (typeof raw.number === "string")
    document.getElementById("simNumber").value = raw.number;
  if (typeof raw.remark === "string")
    document.getElementById("simRemark").value = raw.remark;
  if (typeof raw.account === "string")
    document.getElementById("simAccount").value = raw.account;
  if (
    typeof raw.startDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.startDate)
  )
    document.getElementById("simStartDate").value = raw.startDate;
  if (
    typeof raw.expireDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(raw.expireDate)
  )
    document.getElementById("simExpire").value = raw.expireDate;
  if (raw.cycle != null && /^\d+$/.test(String(raw.cycle)))
    document.getElementById("simCycle").value = String(raw.cycle);
  if (["day", "month", "quarter", "year"].includes(raw.cycleUnit))
    document.getElementById("simCycleUnit").value = raw.cycleUnit;
}

async function clearQuarantine() {
  if (!confirm("确定清空所有待修正记录提示？请确认已完成备份下载或重新录入。"))
    return;
  try {
    await mutate(WORKER_API_URL + "/quarantine", "DELETE", {});
    quarantineItems = [];
    closeQuarantineModal();
    await fetchEsimData();
  } catch (e) {
    alert(e.message);
  }
}

function openNotifyModal() {
  const input = document.querySelector(
    `input[name="notifyMode"][value="${notifyMode}"]`,
  );
  if (input) input.checked = true;
  showDialog("notifyModal");
}

function closeNotifyModal() {
  hideDialog("notifyModal");
}

async function saveNotifySettings() {
  const selected =
    document.querySelector('input[name="notifyMode"]:checked')?.value ||
    "daily";
  try {
    await mutate(WORKER_API_URL + "/settings", "PUT", {
      notifyMode: selected,
    });
    notifyMode = selected;
    alert("通知频率设置已保存");
    closeNotifyModal();
  } catch (e) {
    alert(e.message);
  }
}

async function sendTelegramTest(mode = "test") {
  try {
    await mutate("/api/telegram/test", "POST", { mode });
    alert(
      mode === "summary"
        ? "已向 Telegram 发送到期汇总"
        : "测试消息已发送，请检查 Telegram",
    );
  } catch (e) {
    alert(e.message);
  }
}

let editingRatesDraft = {};

function openRatesModal() {
  if (!ratesSnapshot) return alert("请先刷新面板，加载汇率设置。");
  editingRatesSnapshot = { revision: ratesSnapshot.revision };
  const customExchangeRates = ratesSnapshot.rates;
  const effective = resolveCnyRates(customExchangeRates);
  const used = new Set(["USD", "HKD", "GBP", "EUR", "JPY"]);
  for (const sim of esimData) {
    if (sim.renewCurrency) used.add(sim.renewCurrency.toUpperCase());
    for (const rec of sim.renewalHistory || []) {
      if (rec.currency) used.add(rec.currency.toUpperCase());
    }
  }
  for (const code of Object.keys(customExchangeRates || {})) used.add(code);
  used.delete("CNY");
  used.delete("RMB");
  editingRatesDraft = {};
  for (const code of [...used].sort()) {
    if (effective[code]) editingRatesDraft[code] = effective[code];
  }
  renderRatesEditor();
  document.getElementById("newRateCode").value = "";
  document.getElementById("newRateValue").value = "";
  showDialog("ratesModal");
}

function closeRatesModal() {
  editingRatesSnapshot = null;
  hideDialog("ratesModal");
}

function renderRatesEditor() {
  const container = document.getElementById("ratesList");
  const entries = Object.entries(editingRatesDraft).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  container.innerHTML = entries
    .map(
      ([code, val]) => `
      <div class="flex items-center gap-2 text-xs bg-slate-50/80 dark:bg-slate-800/50 px-3 py-1.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
        <span class="w-14 font-mono font-bold text-slate-700 dark:text-slate-200">${escapeHTML(code)}</span>
        <span class="text-slate-400">1 ${escapeHTML(code)} =</span>
        <input type="number" min="0.000001" max="100000" step="any" data-rate-code="${escapeHTML(code)}" value="${escapeHTML(val)}" aria-label="${escapeHTML(code)} 汇率" class="input-field min-w-0 flex-1 px-2.5 py-1 rounded-lg font-mono text-slate-900 dark:text-white" />
        <span class="text-slate-500 dark:text-slate-400 font-mono">CNY</span>
      </div>`,
    )
    .join("");
}

function collectRatesDraftInputs() {
  for (const input of document.querySelectorAll(
    "#ratesList [data-rate-code]",
  )) {
    const val = Number(input.value);
    if (Number.isFinite(val) && val > 0)
      editingRatesDraft[input.dataset.rateCode] = val;
  }
}

function addRateRow() {
  collectRatesDraftInputs();
  const code = (document.getElementById("newRateCode").value || "")
    .trim()
    .toUpperCase();
  const val = Number(document.getElementById("newRateValue").value);
  if (isCnyCode(code)) return alert("人民币汇率固定为 1，不能自定义");
  if (!/^[A-Z0-9]{1,10}$/.test(code))
    return alert("请输入 1–10 位字母或数字的币种代码");
  if (!Number.isFinite(val) || val <= 0 || val > 100000)
    return alert("请输入大于 0 的有效汇率数字");
  editingRatesDraft[code] = val;
  document.getElementById("newRateCode").value = "";
  document.getElementById("newRateValue").value = "";
  renderRatesEditor();
}

function resetDefaultRates() {
  for (const code of Object.keys(editingRatesDraft)) {
    if (DEFAULT_CNY_RATES[code])
      editingRatesDraft[code] = DEFAULT_CNY_RATES[code];
    else delete editingRatesDraft[code];
  }
  renderRatesEditor();
}

async function saveRatesSettings() {
  const target = editingRatesSnapshot;
  if (!target || !ratesSnapshot) return;
  const generation = sessionGeneration;
  collectRatesDraftInputs();
  const overrides = {};
  for (const [code, val] of Object.entries(editingRatesDraft)) {
    if (!Number.isFinite(val) || val <= 0 || val > 100000)
      return alert(`${code} 汇率无效`);
    if (DEFAULT_CNY_RATES[code] !== val) overrides[code] = val;
  }
  try {
    const response = await mutate(WORKER_API_URL + "/settings", "PUT", {
      exchangeRates: overrides,
      ratesRevision: target.revision,
    });
    const data = await response.json();
    if (generation !== sessionGeneration) return;
    ratesSnapshot = {
      rates: data.exchangeRates || overrides,
      revision: data.ratesRevision,
    };
    renderCostSummary();
    if (editingRatesSnapshot === target) closeRatesModal();
  } catch (e) {
    if (editingRatesSnapshot === target) alert(e.message);
  }
}

async function copyCardText(text, button) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    }
    const icon = button.querySelector("i");
    if (icon) {
      icon.className = "fa-solid fa-check text-green-600";
      setTimeout(() => {
        icon.className = "fa-regular fa-copy";
      }, 1200);
    }
  } catch {
    alert("复制失败，请手动复制");
  }
}

async function toggleTelegramButtons() {
  const enable = !telegramButtonsEnabled;
  const question = enable
    ? "启用后，Telegram 提醒消息下会显示「从到期日续期」「从今天续期」按钮，点击即可在看板中续期。\n\n启用会为机器人设置 Webhook，此后无法再用 getUpdates 查询 Chat ID。是否继续？"
    : "关闭后，之后的提醒消息不再带续期按钮，已发出的按钮也会失效。是否继续？";
  if (!confirm(question)) return;
  try {
    await mutate("/api/telegram/buttons", "POST", { enabled: enable });
    setTelegramButtonsState(enable);
    alert(enable ? "已启用 TG 按钮续期" : "已关闭 TG 按钮续期");
  } catch (e) {
    alert(e.message);
  }
}
const currencyChoices = buildCurrencyChoices();
const simCurrencyPicker = createCurrencyPicker(
  "simRenewCurrency",
  currencyChoices,
);
const renewalCurrencyPicker = createCurrencyPicker(
  "renewCurrencyInput",
  currencyChoices,
);
populatePhoneCards();
document.getElementById("simBrandSearch").addEventListener("input", (event) => {
  populatePhoneCards(event.target.value);
});
document
  .getElementById("simBrandSearch")
  .addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      document.getElementById("simBrand").focus();
    }
  });
document
  .getElementById("simBrand")
  .addEventListener("change", applyPhoneCardPreset);
document.getElementById("esim-container").addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  if (button.dataset.action === "copy") {
    copyCardText(button.dataset.copyText || "", button);
    return;
  }
  const actions = {
    add: openModal,
    reset: () => {
      statusFilter = "all";
      tagFilter = "";
      const search = document.getElementById("searchInput");
      search.value = "";
      search.focus();
      filterAndRender();
    },
    edit: openEditModal,
    renew: openRenewModal,
    history: openRenewalHistory,
    delete: deleteEsim,
  };
  actions[button.dataset.action]?.(button.dataset.cardId);
});
document
  .getElementById("renewalHistoryList")
  .addEventListener("click", (event) => {
    const button = event.target.closest("[data-undo-renew]");
    if (button) undoLastRenewal(button.dataset.undoRenew);
  });
document.getElementById("quarantineList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-repair-quarantine]");
  if (button) repairQuarantineItem(Number(button.dataset.repairQuarantine));
});
document
  .getElementById("stats-container")
  .addEventListener("click", (event) => {
    const card = event.target.closest("[data-status-filter]");
    if (card) setStatusFilter(card.dataset.statusFilter);
  });
document.getElementById("filter-bar").addEventListener("click", (event) => {
  const statusBtn = event.target.closest("[data-status-filter]");
  if (statusBtn) setStatusFilter(statusBtn.dataset.statusFilter);
  const tagBtn = event.target.closest("[data-tag-filter]");
  if (tagBtn) setTagFilter(tagBtn.dataset.tagFilter);
});
document.getElementById("cost-summary").addEventListener("click", (event) => {
  if (event.target.closest("[data-open-rates]")) openRatesModal();
});
document
  .getElementById("esim-container")
  .addEventListener("change", (event) => {
    if (event.target.matches("[data-select-id]"))
      toggleCardSelection(event.target.dataset.selectId, event.target);
  });
document.getElementById("authCode").addEventListener("keydown", (event) => {
  if (event.key === "Enter") verifyCode();
});
document.addEventListener("click", (event) => {
  if (!event.target.closest("#backupControls")) toggleBackupMenu(false);
});
document.addEventListener("keydown", (event) => {
  const modal = document.querySelector('[role="dialog"]:not(.hidden)');
  if (event.key === "Escape") {
    if (modal) {
      const closers = {
        addModal: closeModal,
        renewModal: closeRenewModal,
        renewalHistoryModal: closeRenewalHistoryModal,
        importModal: closeImportModal,
        exportModal: closeExportModal,
        quarantineModal: closeQuarantineModal,
        notifyModal: closeNotifyModal,
        ratesModal: closeRatesModal,
      };
      closers[modal.id]();
    } else if (
      document.getElementById("backupMenuBtn").getAttribute("aria-expanded") ===
      "true"
    ) {
      toggleBackupMenu(false);
      document.getElementById("backupMenuBtn").focus();
    }
  }
  if (event.key === "Tab" && modal) {
    const items = [
      ...modal.querySelectorAll('button,input,select,textarea,[tabindex="0"]'),
    ].filter(
      (el) => !el.disabled && el.type !== "hidden" && !el.closest(".hidden"),
    );
    const first = items[0],
      last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    }
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
});
