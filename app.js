let model;
let stonesDB = {};
let currentStoneKey = null;
let activeStoneKey = null;
let currentStoneConfidence = null;

let chats = [];
let currentChatId = null;
let currentMessages = [];

let learnedExamples = [];
let customStones = {};
let lastPrediction = null;

// الدور الحالي: null (لم يُختر بعد) | 'user' | 'admin'
let currentRole = null;

// ⚠️ ضع مفتاح Groq هنا (يبدأ بـ gsk_) للحوار الذكي الكامل
const GROQ_KEY = "ضع_مفتاح_gsk_هنا";

const STORAGE_KEY_CHATS = "yemenStoneChats_v2";
const OLD_STORAGE_KEY = "yemenStoneChatHistory_v1";
const LEARNING_KEY = "yemenStoneLearned_v1";
const CUSTOM_STONES_KEY = "yemenStoneCustom_v1";
const ADMIN_CREDS_KEY = "yemenStoneAdminCreds_v1";

// 🔐 بيانات دخول المسؤول الافتراضية (يمكن تغييرها من هنا أو من localStorage)
const DEFAULT_ADMIN = { username: "admin", password: "admin123" };

const MAX_CHATS = 100;
const MAX_MESSAGES_PER_CHAT = 200;
const MAX_LEARNED = 120;

const statusEl = document.getElementById('status');
const imageUpload = document.getElementById('imageUpload');
const stoneImage = document.getElementById('stoneImage');
const previewContainer = document.getElementById('previewContainer');
const resultCard = document.getElementById('resultCard');
const modal = document.getElementById('imageModal');
const modalImg = document.getElementById('modalImage');
const drawer = document.getElementById('historyDrawer');
const backdrop = document.getElementById('drawerBackdrop');

modal.addEventListener('click', () => modal.classList.remove('active'));

// ============ تطبيع النص العربي ============
function normalizeArabic(str) {
  return str
    .replace(/[أإآآا]/g, 'ا')
    .replace(/[ةه]/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u0652]/g, '')
    .toLowerCase()
    .trim();
}

// ============ التخزين: المحادثات ============
function loadChatsFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CHATS);
    chats = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(chats)) chats = [];
    chats = chats.filter(c => c && c.id && Array.isArray(c.messages) && c.messages.length > 0);

    if (chats.length === 0) {
      const oldRaw = localStorage.getItem(OLD_STORAGE_KEY);
      if (oldRaw) {
        const oldMsgs = JSON.parse(oldRaw);
        if (Array.isArray(oldMsgs) && oldMsgs.length > 0) {
          chats.push({
            id: "migrated_" + Date.now(),
            title: "محادثة سابقة",
            createdAt: Date.now() - 1000,
            updatedAt: Date.now() - 1000,
            activeStoneKey: null,
            stoneKey: null,
            confidence: null,
            messages: oldMsgs.slice(-MAX_MESSAGES_PER_CHAT)
          });
          saveChatsToStorage();
        }
      }
    }
  } catch (e) {
    chats = [];
  }
}

function saveChatsToStorage() {
  try {
    if (chats.length > MAX_CHATS) chats = chats.slice(0, MAX_CHATS);
    chats.forEach(c => {
      if (c.messages && c.messages.length > MAX_MESSAGES_PER_CHAT) {
        c.messages = c.messages.slice(-MAX_MESSAGES_PER_CHAT);
      }
    });
    localStorage.setItem(STORAGE_KEY_CHATS, JSON.stringify(chats));
  } catch (e) {
    console.error(e);
  }
}

function getCurrentChat() {
  return chats.find(c => c.id === currentChatId) || null;
}

function ensureCurrentChat(titleFallback = "محادثة جديدة") {
  if (currentChatId) {
    const existing = getCurrentChat();
    if (existing) return existing;
  }
  const title = (titleFallback || "محادثة").slice(0, 35);
  const newChat = {
    id: "chat_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
    title,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    activeStoneKey,
    stoneKey: currentStoneKey,
    confidence: currentStoneConfidence,
    messages: []
  };
  chats.unshift(newChat);
  currentChatId = newChat.id;
  currentMessages = newChat.messages;
  saveChatsToStorage();
  return newChat;
}

function persistCurrentChat() {
  const chat = getCurrentChat();
  if (!chat) return;
  chat.updatedAt = Date.now();
  chat.activeStoneKey = activeStoneKey;
  if (currentStoneKey) {
    chat.stoneKey = currentStoneKey;
    chat.confidence = currentStoneConfidence;
  }
  saveChatsToStorage();
}

window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY_CHATS) {
    loadChatsFromStorage();
    if (drawer.classList.contains('open')) renderHistoryList();
  }
});

// ============ التخزين: التعلم ============
function loadCustomStones() {
  try {
    const raw = localStorage.getItem(CUSTOM_STONES_KEY);
    customStones = raw ? JSON.parse(raw) : {};
    if (!customStones || typeof customStones !== 'object') customStones = {};
  } catch (e) {
    customStones = {};
  }
}

function saveCustomStones() {
  try { localStorage.setItem(CUSTOM_STONES_KEY, JSON.stringify(customStones)); } catch (e) {}
}

function loadLearnedExamples() {
  try {
    const raw = localStorage.getItem(LEARNING_KEY);
    learnedExamples = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(learnedExamples)) learnedExamples = [];
    learnedExamples = learnedExamples.filter(e => e && e.label && e.thumb).slice(0, MAX_LEARNED);
  } catch (e) {
    learnedExamples = [];
  }
}

function saveLearnedExamples() {
  try {
    localStorage.setItem(LEARNING_KEY, JSON.stringify(learnedExamples));
  } catch (e) {
    alert("مساحة التخزين ممتلئة، احذف بعض الأمثلة المتعلمة.");
  }
}

// ============ متجهات الصور (k-NN) ============
function imageElementToVector(img, size = 24) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return null;
  const s = Math.min(w, h);
  ctx.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  const n = size * size;
  let mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    mr += data[j]; mg += data[j + 1]; mb += data[j + 2];
  }
  mr /= n; mg /= n; mb /= n;
  const vec = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    vec[i * 3] = (data[j] - mr) / 128;
    vec[i * 3 + 1] = (data[j + 1] - mg) / 128;
    vec[i * 3 + 2] = (data[j + 2] - mb) / 128;
  }
  return vec;
}

function dataURLToImage(dataURL) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataURL;
  });
}

function makeThumbFromImage(img, size = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const s = Math.min(w, h);
  ctx.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.65);
}

function cosineSim(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

async function rebuildLearnedVectors() {
  for (const ex of learnedExamples) {
    if (!ex.vector) {
      const img = await dataURLToImage(ex.thumb);
      if (img) ex.vector = imageElementToVector(img);
    }
  }
}

function computeKnnScores(vec) {
  const scores = {};
  let maxSim = 0;
  if (!vec || learnedExamples.length === 0) return { scores, maxSim };
  for (const ex of learnedExamples) {
    if (!ex.vector) continue;
    const sim = cosineSim(vec, ex.vector);
    if (sim > maxSim) maxSim = sim;
    const w = Math.max(0, sim - 0.65);
    if (w > 0) {
      const ww = w * w;
      scores[ex.label] = (scores[ex.label] || 0) + ww;
    }
  }
  return { scores, maxSim };
}

function addLearnedExample(label, thumb) {
  if (currentRole !== 'admin') return;
  if (!label || !thumb) return;
  learnedExamples.unshift({
    id: "ex_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
    label,
    thumb,
    ts: Date.now()
  });
  if (learnedExamples.length > MAX_LEARNED) learnedExamples = learnedExamples.slice(0, MAX_LEARNED);
  saveLearnedExamples();
  rebuildLearnedVectors().then(() => {
    updateLearnBadge();
    renderLearnedList();
  });
}

// ============ إدارة الدور والدخول ============
function getAdminCreds() {
  try {
    const raw = localStorage.getItem(ADMIN_CREDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.username && parsed.password) return parsed;
    }
  } catch (e) {}
  return { ...DEFAULT_ADMIN };
}

function showRoleGate() {
  hideAdminLogin();
  document.getElementById('roleGate').classList.add('active');
}

function hideRoleGate() {
  document.getElementById('roleGate').classList.remove('active');
}

function showAdminLogin() {
  document.getElementById('roleChoice').classList.add('hidden');
  document.getElementById('adminLoginBox').classList.remove('hidden');
  document.getElementById('adminUser').value = '';
  document.getElementById('adminPass').value = '';
}

function hideAdminLogin() {
  document.getElementById('adminLoginBox').classList.add('hidden');
  document.getElementById('roleChoice').classList.remove('hidden');
}

function addWelcomeForRole() {
  const msg = currentRole === 'admin'
    ? 'مرحباً أيها المسؤول! يمكنك الآن إدارة التعلّم والتصحيحات وإضافة أحجار جديدة. اضغط «☰ سجل المحادثات» لرؤية السابق.'
    : 'مرحباً بك! يمكنك رفع صورة حجر، أو البحث بالاسم، أو سؤالي مباشرة. اضغط «☰ سجل المحادثات» لرؤية محادثاتك السابقة.';
  renderBubble('assistant', msg);
}

function applyRoleUI() {
  const learnBtn = document.getElementById('learnBtn');
  const roleBadge = document.getElementById('roleBadge');
  const feedbackBox = document.getElementById('feedbackBox');

  if (currentRole === 'admin') {
    learnBtn?.classList.remove('hidden');
    if (roleBadge) {
      roleBadge.textContent = '🔐 مسؤول';
      roleBadge.classList.add('admin');
    }
  } else {
    learnBtn?.classList.add('hidden');
    if (roleBadge) {
      roleBadge.textContent = '👤 مستخدم';
      roleBadge.classList.remove('admin');
    }
    feedbackBox?.classList.add('hidden');
    closeLearnModal();
  }
}

function selectRole(role) {
  if (role === 'user') {
    currentRole = 'user';
    applyRoleUI();
    hideRoleGate();
    addWelcomeForRole();
  }
}

function loginAdmin() {
  const user = document.getElementById('adminUser').value.trim();
  const pass = document.getElementById('adminPass').value;
  const creds = getAdminCreds();

  if (user === creds.username && pass === creds.password) {
    currentRole = 'admin';
    applyRoleUI();
    hideRoleGate();
    addWelcomeForRole();
  } else {
    alert('اسم المستخدم أو كلمة المرور غير صحيحة.');
  }
}

function openRoleGate() {
  currentRole = null;
  applyRoleUI();
  showRoleGate();
}

// ============ تصفير الواجهة ============
function resetStoneUI() {
  previewContainer.classList.add('hidden');
  stoneImage.src = '';
  imageUpload.value = '';

  resultCard.classList.add('hidden');
  document.getElementById('stoneTitle').textContent = '';
  document.getElementById('confidenceText').textContent = '';
  document.getElementById('stoneDetails').innerHTML = '';
  document.getElementById('samplesContainer').classList.add('hidden');
  document.getElementById('samplesGrid').innerHTML = '';
  document.getElementById('feedbackBox')?.classList.add('hidden');

  const sr = document.getElementById('searchResult');
  if (sr) sr.classList.add('hidden');
  document.getElementById('searchQuery').value = '';
  document.getElementById('userQuestion').value = '';

  lastPrediction = null;
  statusEl.textContent = '✅ الوكيل جاهز! اختر صورة حجر أو ابحث بالاسم.';
  statusEl.style.color = '#1e7e34';
}

// ============ عرض الرسائل ============
function renderBubble(role, text) {
  const history = document.getElementById('chatHistory');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.textContent = text;
  history.appendChild(div);
  history.scrollTop = history.scrollHeight;
}

function addChatMessage(role, text, save = true) {
  renderBubble(role, text);
  if (save) {
    let fallbackTitle = role === 'user' ? text : "محادثة جديدة";
    if (role !== 'user' && currentStoneKey && stonesDB[currentStoneKey]) {
      fallbackTitle = stonesDB[currentStoneKey].name;
    }
    const chat = ensureCurrentChat(fallbackTitle);
    chat.messages.push({ role, text, ts: Date.now() });
    if (currentStoneKey) {
      chat.stoneKey = currentStoneKey;
      chat.confidence = currentStoneConfidence;
    }
    chat.activeStoneKey = activeStoneKey;
    currentMessages = chat.messages;
    persistCurrentChat();
  }
}

// ============ السجل الجانبي ============
function openHistoryDrawer() {
  loadChatsFromStorage();
  renderHistoryList();
  drawer.classList.add('open');
  backdrop.classList.add('active');
}

function closeHistoryDrawer() {
  drawer.classList.remove('open');
  backdrop.classList.remove('active');
}

function getDateGroup(ts) {
  const now = new Date();
  const d = new Date(ts);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMsg = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - startOfMsg) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return "اليوم";
  if (diffDays === 1) return "أمس";
  if (diffDays <= 7) return "خلال 7 أيام";
  if (diffDays <= 30) return "خلال 30 يوماً";
  return "أقدم";
}

function renderHistoryList() {
  const container = document.getElementById('historyList');
  const q = normalizeArabic(document.getElementById('historySearch')?.value || '');
  container.innerHTML = '';

  const headerTitle = document.querySelector('.drawer-header h3');
  if (headerTitle) headerTitle.textContent = `المحادثات السابقة (${chats.length})`;

  const filtered = chats.filter(c => {
    if (!q) return true;
    if (normalizeArabic(c.title).includes(q)) return true;
    return (c.messages || []).some(m => normalizeArabic(m.text).includes(q));
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-history">لا توجد محادثات سابقة</div>';
    return;
  }

  const groups = ["اليوم", "أمس", "خلال 7 أيام", "خلال 30 يوماً", "أقدم"];
  groups.forEach(groupName => {
    const items = filtered.filter(c => getDateGroup(c.updatedAt || c.createdAt) === groupName);
    if (items.length === 0) return;

    const label = document.createElement('div');
    label.className = 'history-group-label';
    label.textContent = groupName;
    container.appendChild(label);

    items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    items.forEach(chat => {
      const row = document.createElement('div');
      row.className = 'history-item' + (chat.id === currentChatId ? ' active' : '');
      row.onclick = () => loadChatById(chat.id);

      const titleSpan = document.createElement('span');
      titleSpan.className = 'history-item-text';
      titleSpan.textContent = chat.title || 'محادثة';

      const actions = document.createElement('div');
      const delBtn = document.createElement('button');
      delBtn.className = 'delete-chat-btn';
      delBtn.innerHTML = '🗑️';
      delBtn.onclick = (e) => {
        e.stopPropagation();
        deleteChatById(chat.id);
      };

      actions.appendChild(delBtn);
      row.appendChild(titleSpan);
      row.appendChild(actions);
      container.appendChild(row);
    });
  });
}

function loadChatById(id) {
  const chat = chats.find(c => c.id === id);
  if (!chat) return;

  currentChatId = chat.id;
  currentMessages = chat.messages || [];
  activeStoneKey = chat.activeStoneKey || chat.stoneKey || null;

  previewContainer.classList.add('hidden');
  stoneImage.src = '';
  imageUpload.value = '';
  const sr = document.getElementById('searchResult');
  if (sr) sr.classList.add('hidden');
  document.getElementById('searchQuery').value = '';
  document.getElementById('userQuestion').value = '';
  document.getElementById('feedbackBox')?.classList.add('hidden');

  if (chat.stoneKey && stonesDB[chat.stoneKey]) {
    currentStoneKey = chat.stoneKey;
    currentStoneConfidence = chat.confidence || 100;
    displayStoneInfo(currentStoneKey, currentStoneConfidence);
  } else {
    currentStoneKey = null;
    currentStoneConfidence = null;
    resultCard.classList.add('hidden');
  }

  statusEl.textContent = '✅ الوكيل جاهز! اختر صورة حجر أو ابحث بالاسم.';
  statusEl.style.color = '#1e7e34';

  const history = document.getElementById('chatHistory');
  history.innerHTML = '';
  currentMessages.forEach(m => renderBubble(m.role, m.text));

  closeHistoryDrawer();
}

function startNewChat() {
  currentChatId = null;
  currentMessages = [];
  currentStoneKey = null;
  activeStoneKey = null;
  currentStoneConfidence = null;

  resetStoneUI();

  document.getElementById('chatHistory').innerHTML = '';
  renderBubble('assistant', 'مرحباً! يمكنك رفع صورة حجر، أو البحث بالاسم، أو سؤالي مباشرة. اضغط «☰ سجل المحادثات» لرؤية محادثاتك السابقة.');

  closeHistoryDrawer();
}

function deleteChatById(id) {
  if (!confirm("حذف هذه المحادثة نهائياً؟")) return;
  chats = chats.filter(c => c.id !== id);
  saveChatsToStorage();

  if (currentChatId === id) {
    currentChatId = null;
    currentMessages = [];
    currentStoneKey = null;
    activeStoneKey = null;
    currentStoneConfidence = null;
    resetStoneUI();
    document.getElementById('chatHistory').innerHTML = '';
    renderBubble('assistant', 'تم حذف المحادثة. يمكنك بدء محادثة جديدة.');
  }

  renderHistoryList();
}

// ============ التهيئة ============
async function init() {
  applyRoleUI();

  try {
    loadCustomStones();
    const response = await fetch('./stones.json');
    stonesDB = await response.json();
    Object.assign(stonesDB, customStones);

    model = await tmImage.load('./model/model.json', './model/metadata.json');
    statusEl.textContent = '✅ الوكيل جاهز! اختر صورة حجر أو ابحث بالاسم.';
    statusEl.style.color = '#1e7e34';

    loadChatsFromStorage();
    loadLearnedExamples();
    await rebuildLearnedVectors();
    updateLearnBadge();
    renderLearnedList();
  } catch (error) {
    statusEl.textContent = '❌ خطأ في تحميل الملفات. تأكد من model وstones.json';
    statusEl.style.color = '#c0392b';
    console.error(error);
  }
}

// ============ رفع الصورة والتحليل ============
imageUpload.addEventListener('change', function(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    stoneImage.src = e.target.result;
    previewContainer.classList.remove('hidden');
    stoneImage.onload = () => analyzeStone();
  };
  reader.readAsDataURL(file);
});

async function analyzeStone() {
  statusEl.textContent = '🔍 جاري فحص الحجر...';
  resultCard.classList.add('hidden');

  const predictions = await model.predict(stoneImage);
  const tmMap = {};
  predictions.forEach(p => { tmMap[p.className] = p.probability; });

  const thumb = makeThumbFromImage(stoneImage);
  const vec = imageElementToVector(stoneImage);
  const { scores: knnScores, maxSim } = computeKnnScores(vec);
  const knnTotal = Object.values(knnScores).reduce((a, b) => a + b, 0);

  let finalMap = { ...tmMap };
  let alpha = 0;
  let usedKnn = false;

  if (knnTotal > 0 && learnedExamples.length > 0) {
    const strength = Math.max(0, Math.min(1, (maxSim - 0.65) / 0.35));
    alpha = strength * 0.75;
    if (alpha > 0.05) {
      usedKnn = true;
      const knnNorm = {};
      for (const k in knnScores) knnNorm[k] = knnScores[k] / knnTotal;
      const allLabels = new Set([...Object.keys(tmMap), ...Object.keys(knnNorm)]);
      finalMap = {};
      allLabels.forEach(l => {
        const tm = tmMap[l] || 0;
        const kn = knnNorm[l] || 0;
        finalMap[l] = tm * (1 - alpha) + kn * alpha;
      });
    }
  }

  let bestLabel = null;
  let bestProb = 0;
  for (const l in finalMap) {
    if (finalMap[l] > bestProb) {
      bestProb = finalMap[l];
      bestLabel = l;
    }
  }

  const confidencePercent = Math.round(bestProb * 100);

  if (!bestLabel || confidencePercent < 65 || !stonesDB[bestLabel]) {
    statusEl.textContent = '⚠️ الصورة غير واضحة أو الحجر غير معروف.';
    resultCard.classList.add('hidden');
    return;
  }

  statusEl.textContent = usedKnn
    ? `✅ تم التعرف (بمساعدة ${learnedExamples.length} مثالاً متعلماً)!`
    : '✅ تم التعرف على الحجر بنجاح!';
  statusEl.style.color = '#1e7e34';

  currentStoneKey = bestLabel;
  activeStoneKey = bestLabel;
  currentStoneConfidence = confidencePercent;
  lastPrediction = { label: bestLabel, confidence: confidencePercent, thumb };

  displayStoneInfo(bestLabel, confidencePercent);

  if (currentRole === 'admin') {
    resetFeedbackUI();
  } else {
    document.getElementById('feedbackBox')?.classList.add('hidden');
  }

  const stoneName = stonesDB[bestLabel]?.name || bestLabel;
  ensureCurrentChat(stoneName);

  const msg = currentRole === 'admin'
    ? `تم التعرف على الحجر: ${stoneName}. هل التصنيف صحيح؟ يمكنك تعليمي بالتصحيح.`
    : `تم التعرف على الحجر: ${stoneName}. يمكنك سؤالي عنه الآن.`;
  addChatMessage('assistant', msg);
}

function displayStoneInfo(key, confidence) {
  const data = stonesDB[key];
  if (!data) {
    document.getElementById('stoneTitle').textContent = key;
    document.getElementById('confidenceText').textContent = `نسبة التأكد: ${confidence}%`;
    document.getElementById('stoneDetails').textContent = 'لا توجد تفاصيل مسجلة لهذا الحجر.';
    document.getElementById('samplesContainer').classList.add('hidden');
  } else {
    document.getElementById('stoneTitle').textContent = data.name;
    document.getElementById('confidenceText').textContent = `نسبة التأكد: ${confidence}%`;
    document.getElementById('stoneDetails').innerHTML = `
      <p><strong>الخصائص:</strong> ${data.features}</p>
      <p><strong>السعر التقريبي:</strong> ${data.price || 'غير محدد'}</p>
    `;

    const samplesContainer = document.getElementById('samplesContainer');
    const samplesGrid = document.getElementById('samplesGrid');
    samplesGrid.innerHTML = '';

    if (data.samples && data.samples.length > 0) {
      data.samples.forEach(src => {
        const img = document.createElement('img');
        img.src = src;
        img.alt = data.name;
        img.onerror = () => { img.style.display = 'none'; };
        img.addEventListener('click', () => {
          modalImg.src = src;
          modal.classList.add('active');
        });
        samplesGrid.appendChild(img);
      });
      samplesContainer.classList.remove('hidden');
    } else {
      samplesContainer.classList.add('hidden');
    }
  }
  resultCard.classList.remove('hidden');
}

// ============ التغذية الراجعة والتعلم (للمسؤول فقط) ============
function resetFeedbackUI() {
  const fb = document.getElementById('feedbackBox');
  if (!fb) return;
  if (currentRole === 'admin') fb.classList.remove('hidden');
  else fb.classList.add('hidden');
  const cp = document.getElementById('correctionPanel');
  if (cp) cp.classList.add('hidden');
}

function submitFeedback(isCorrect) {
  if (currentRole !== 'admin') return;
  if (!lastPrediction || !currentStoneKey) return;

  if (isCorrect) {
    addLearnedExample(currentStoneKey, lastPrediction.thumb);
    alert('شكراً! تم تعزيز معرفة الوكيل بهذا النوع ✅');
    document.getElementById('feedbackBox')?.classList.add('hidden');
  } else {
    openCorrectionPanel();
  }
}

function openCorrectionPanel() {
  if (currentRole !== 'admin') return;
  const sel = document.getElementById('correctLabelSelect');
  if (!sel) return;
  sel.innerHTML = '';
  for (const key in stonesDB) {
    const o = document.createElement('option');
    o.value = key;
    o.textContent = stonesDB[key].name;
    sel.appendChild(o);
  }
  const optNew = document.createElement('option');
  optNew.value = '__new__';
  optNew.textContent = '➕ نوع جديد...';
  sel.appendChild(optNew);
  if (currentStoneKey) sel.value = currentStoneKey;
  document.getElementById('correctionPanel').classList.remove('hidden');
}

function closeCorrection() {
  document.getElementById('correctionPanel').classList.add('hidden');
}

function saveCorrection() {
  if (currentRole !== 'admin') return;

  let val = document.getElementById('correctLabelSelect').value;

  if (val === '__new__') {
    const name = prompt('اكتب اسم الحجر الجديد:');
    if (!name || !name.trim()) return;
    const key = 'custom_' + Date.now();
    customStones[key] = {
      name: name.trim(),
      regions: 'غير محدد',
      uses: 'غير محدد',
      features: 'حجر مضاف من المستخدم وتعلّم الوكيل منه.',
      diff: 'غير محدد',
      price: 'غير محدد',
      samples: []
    };
    saveCustomStones();
    Object.assign(stonesDB, customStones);
    val = key;
  }

  if (!lastPrediction) return;
  addLearnedExample(val, lastPrediction.thumb);

  currentStoneKey = val;
  activeStoneKey = val;
  currentStoneConfidence = 100;
  displayStoneInfo(val, 100);

  addChatMessage('assistant', `تم تصحيح التصنيف إلى «${stonesDB[val]?.name || val}» وتعلّم الوكيل من هذه الصورة.`);

  document.getElementById('feedbackBox')?.classList.add('hidden');
  closeCorrection();
  alert('تم تعليم الوكيل بنجاح 🎓');
}

// ============ المكتبة المتعلمة ============
function updateLearnBadge() {
  const el = document.getElementById('learnCount');
  if (el) el.textContent = learnedExamples.length;
  const stat = document.getElementById('learnStats');
  if (stat) stat.textContent = `عدد الأمثلة المتعلمة: ${learnedExamples.length}`;
}

function renderLearnedList() {
  const c = document.getElementById('learnedList');
  if (!c) return;
  c.innerHTML = '';
  if (learnedExamples.length === 0) {
    c.innerHTML = '<div class="empty-history">لم يتعلم الوكيل أي مثال بعد.</div>';
    return;
  }
  learnedExamples.forEach(ex => {
    const row = document.createElement('div');
    row.className = 'learned-item';
    const img = document.createElement('img');
    img.src = ex.thumb;
    const span = document.createElement('span');
    span.textContent = stonesDB[ex.label]?.name || ex.label;
    const del = document.createElement('button');
    del.className = 'delete-chat-btn';
    del.textContent = '🗑️';
    del.onclick = () => {
      if (currentRole !== 'admin') return;
      learnedExamples = learnedExamples.filter(e => e.id !== ex.id);
      saveLearnedExamples();
      renderLearnedList();
      updateLearnBadge();
    };
    row.appendChild(img);
    row.appendChild(span);
    row.appendChild(del);
    c.appendChild(row);
  });
}

function openLearnModal() {
  if (currentRole !== 'admin') {
    alert('هذه الميزة متاحة للمسؤول فقط.');
    return;
  }
  updateLearnBadge();
  renderLearnedList();
  document.getElementById('learnModal').classList.add('active');
}

function closeLearnModal() {
  document.getElementById('learnModal').classList.remove('active');
}

function addCustomStoneFromModal() {
  if (currentRole !== 'admin') return;
  const name = document.getElementById('newStoneName').value.trim();
  const price = document.getElementById('newStonePrice').value.trim() || 'غير محدد';
  if (!name) {
    alert('اكتب اسم الحجر');
    return;
  }
  const key = 'custom_' + Date.now();
  customStones[key] = {
    name,
    regions: 'غير محدد',
    uses: 'غير محدد',
    features: 'حجر مضاف من المستخدم.',
    diff: 'غير محدد',
    price,
    samples: []
  };
  saveCustomStones();
  Object.assign(stonesDB, customStones);
  document.getElementById('newStoneName').value = '';
  document.getElementById('newStonePrice').value = '';
  alert('تم إضافة النوع.');
}

function exportLearning() {
  if (currentRole !== 'admin') return;
  const data = {
    examples: learnedExamples.map(e => ({ label: e.label, thumb: e.thumb, ts: e.ts })),
    customStones
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'yemen_stones_learning.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

function importLearning(ev) {
  if (currentRole !== 'admin') {
    ev.target.value = '';
    return;
  }
  const f = ev.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (Array.isArray(data.examples)) {
        data.examples.forEach(e => {
          if (e.label && e.thumb) {
            learnedExamples.push({
              id: 'ex_' + Date.now() + Math.random().toString(36).slice(2, 6),
              label: e.label,
              thumb: e.thumb,
              ts: e.ts || Date.now()
            });
          }
        });
        learnedExamples = learnedExamples.slice(0, MAX_LEARNED);
        saveLearnedExamples();
        rebuildLearnedVectors().then(() => {
          renderLearnedList();
          updateLearnBadge();
        });
      }
      if (data.customStones && typeof data.customStones === 'object') {
        Object.assign(customStones, data.customStones);
        saveCustomStones();
        Object.assign(stonesDB, customStones);
      }
      alert('تم الاستيراد بنجاح');
    } catch (e) {
      alert('ملف غير صالح');
    }
  };
  r.readAsText(f);
  ev.target.value = '';
}

function clearLearning() {
  if (currentRole !== 'admin') return;
  if (!confirm('حذف كل الأمثلة المتعلمة؟')) return;
  learnedExamples = [];
  saveLearnedExamples();
  renderLearnedList();
  updateLearnBadge();
}

// ============ الأسئلة السريعة ============
function askAgent(topic) {
  const question = topic === 'regions' ? 'أين يتواجد؟' :
                   topic === 'uses' ? 'ما هي استخداماته؟' :
                   topic === 'price' ? 'كم سعره؟' :
                   'كيف أميزه عن غيره؟';
  addChatMessage('user', question);

  const key = activeStoneKey || currentStoneKey;
  if (!key || !stonesDB[key]) {
    addChatMessage('assistant', 'يرجى أولاً ذكر اسم الحجر في سؤالك (مثل: كم سعر حجر حبش؟) أو ارفع صورته.');
    return;
  }
  const data = stonesDB[key];

  let answer = '';
  if (topic === 'regions') answer = `📍 يتواجد ${data.name} في: ${data.regions}`;
  if (topic === 'uses') answer = `🏗️ أبرز الاستخدامات: ${data.uses}`;
  if (topic === 'diff') answer = `🔎 كيف تميزه: ${data.diff}`;
  if (topic === 'price') answer = `💰 السعر التقريبي لـ ${data.name}: ${data.price || 'غير محدد'}`;
  addChatMessage('assistant', answer);
}

// ============ تحليل السؤال ============
function detectStoneFromText(text) {
  const t = normalizeArabic(text);
  for (const key in stonesDB) {
    const data = stonesDB[key];
    const fullName = normalizeArabic(data.name);
    const shortName = normalizeArabic(data.name.replace('حجر ', ''));
    if (t.includes(fullName) || t.includes(shortName) || t.includes(key.toLowerCase())) {
      return key;
    }
  }
  if (t.includes('حبش')) return 'habash';
  if (t.includes('رخام') && t.includes('ابيض')) return 'rukham_abyad';
  if (t.includes('رخام') && t.includes('ازرق')) return 'rukham_azraq';
  if (t.includes('قصه') || t.includes('قص')) return 'shisar_qissa';
  if (t.includes('رقمه') || t.includes('ترقيم') || t.includes('نقش')) return 'shisar_raqma';
  return null;
}

function detectQuestionType(q) {
  const t = normalizeArabic(q);
  if (t.includes('سعر') || t.includes('بكم') || t.includes('كم') || t.includes('ثمن') || t.includes('تكلفه') || t.includes('بكام'))
    return 'price';
  if (t.includes('فرق') || t.includes('الفرق') || t.includes('مقارنه') || t.includes('قارن') || t.includes('تمييز') || t.includes('يميز'))
    return 'compare';
  if (t.includes('نصيحه') || t.includes('تنصح') || t.includes('اشتري') || t.includes('افضل') || t.includes('اختيار') || t.includes('اي نوع'))
    return 'advice';
  if (t.includes('اين') || t.includes('منطقه') || t.includes('محافظه') || t.includes('يوجد') || t.includes('يتواجد'))
    return 'regions';
  if (t.includes('استخدام') || t.includes('استخدامات') || t.includes('يستخدم') || t.includes('يصلح') || t.includes('بناء') || t.includes('درج'))
    return 'uses';
  if (t.includes('خصائص') || t.includes('مميزات') || t.includes('وصف') || t.includes('ما هو') || t.includes('ماذا عن'))
    return 'features';
  return 'general';
}

// ============ المحادثة المكتوبة ============
async function askCustomQuestion() {
  const q = document.getElementById('userQuestion').value.trim();
  if (!q) return;
  document.getElementById('userQuestion').value = '';
  addChatMessage('user', q);

  const history = document.getElementById('chatHistory');
  const thinkingDiv = document.createElement('div');
  thinkingDiv.className = 'chat-msg thinking';
  thinkingDiv.textContent = '⏳ جاري التفكير...';
  history.appendChild(thinkingDiv);
  history.scrollTop = history.scrollHeight;

  const detectedKey = detectStoneFromText(q);
  if (detectedKey) {
    activeStoneKey = detectedKey;
    persistCurrentChat();
  }

  const targetKey = activeStoneKey || currentStoneKey;
  const d = stonesDB[targetKey] || {};
  const qType = detectQuestionType(q);

  if (typeof GROQ_KEY === 'string' && GROQ_KEY.startsWith('gsk_')) {
    try {
      const systemPrompt = `أنت خبير ميداني يمني متخصص حصرياً في أحجار البناء اليمنية.
الأنواع المتاحة موجودة في JSON أدناه.
قواعد:
1. أجب بالعربية بأسلوب خبير مختصر (3-5 جمل).
2. إذا ذكر المستخدم اسم حجر، أجب عن ذلك الحجر.
3. إذا لم يذكر اسم حجر، أجب عن الحجر الذي يدور حوله الحديث.
4. إذا سأل عن الفروق، قارن بين الأنواع المذكورة.
5. إذا طلب نصيحة/شراء/اختيار، أعطِ توصية واضحة مع سبب.
6. إذا سأل عن السعر، استخدم حقل price من البيانات بدقة.
7. لا تخرج عن موضوع الأحجار اليمنية إطلاقاً.`;

      const contextInfo = `
معلومات الأنواع المتاحة (JSON):
${JSON.stringify(stonesDB)}

الحجر المكتشف من الصورة: ${currentStoneKey || 'غير محدد'}
سياق المحادثة (آخر حجر): ${activeStoneKey || 'غير محدد'}
الحجر المقصود: ${targetKey || 'غير محدد'}
نوع السؤال: ${qType}
سؤال المستخدم: ${q}
`;

      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${GROQ_KEY}`
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: contextInfo }
          ],
          max_tokens: 300,
          temperature: 0.5
        })
      });
      const result = await res.json();
      thinkingDiv.remove();
      const answer = result.choices?.[0]?.message?.content?.trim() || 'لم أستطع الإجابة.';
      addChatMessage('assistant', answer);
      return;
    } catch (e) {
      thinkingDiv.remove();
    }
  }

  thinkingDiv.remove();
  let reply = '';

  if (qType === 'price') {
    if (!targetKey) {
      reply = 'يرجى ذكر اسم الحجر (مثلاً: كم سعر حجر حبش؟ أو كم سعر الرخام الأبيض؟).';
    } else {
      reply = `💰 السعر التقريبي لـ ${d.name || ''}: ${d.price || 'غير محدد'}`;
    }
  } else if (qType === 'compare') {
    const nq = normalizeArabic(q);
    const mentioned = Object.keys(stonesDB).filter(k => {
      const name = normalizeArabic(stonesDB[k].name).replace('حجر ', '');
      return nq.includes(name) || nq.includes(k.toLowerCase());
    });
    if (mentioned.length >= 2) {
      const [a, b] = mentioned.map(k => stonesDB[k]);
      reply = `🔎 الفرق بين ${a.name} و${b.name}:\n- ${a.name}: ${a.diff} | السعر: ${a.price}\n- ${b.name}: ${b.diff} | السعر: ${b.price}`;
    } else if (targetKey) {
      reply = `🔎 ${d.diff || 'يرجى تحديد الحجرين للمقارنة.'}`;
    } else {
      reply = 'يرجى ذكر اسمي الحجرين للمقارنة.';
    }
  } else if (qType === 'advice') {
    const nq = normalizeArabic(q);
    const isCoastal = nq.includes('ساحل') || nq.includes('عدن') || nq.includes('مكلا') || nq.includes('حديده');
    const isMountain = nq.includes('صنعاء') || nq.includes('اب') || nq.includes('تعز') || nq.includes('ذمار') || nq.includes('جبال');
    if (isCoastal) {
      reply = `💡 في المناطق الساحلية الرطبة، أنصح بـ «حجر حبش» (5-8 آلاف) أو «رخام أزرق» (10-15 ألف) لمقاومتهما الرطوبة.`;
    } else if (isMountain) {
      reply = `💡 في المناطق الجبلية، «حجر حبش» (5-8 آلاف) للعزل، و«رخام أبيض» (10-15 ألف) للواجهات الفاخرة، و«شيصر» (5-8 آلاف) للبناء الاقتصادي.`;
    } else {
      reply = `💡 نصيحتي: للبناء الاقتصادي اختر «شيصر» أو «حبش» (5-8 آلاف)، وللواجهات الفاخرة «رخام أبيض/أزرق» (10-15 ألف).`;
    }
  } else if (!targetKey) {
    reply = 'يرجى ذكر اسم الحجر في سؤالك أو ارفع صورة له أولاً.';
  } else if (qType === 'regions') {
    reply = `📍 يتواجد ${d.name || ''} في: ${d.regions || 'غير محدد'}`;
  } else if (qType === 'uses') {
    reply = `🏗️ أبرز الاستخدامات: ${d.uses || 'غير محدد'}`;
  } else if (qType === 'features') {
    reply = `🪨 خصائص ${d.name || ''}: ${d.features || 'غير محدد'} | السعر: ${d.price || ''}`;
  } else {
    reply = `بخصوص ${d.name || ''}: ${d.features || ''} ويتواجد في ${d.regions || ''}. السعر التقريبي: ${d.price || 'غير محدد'}.`;
  }
  addChatMessage('assistant', reply);
}

// ============ البحث النصي ============
function searchStone() {
  const q = document.getElementById('searchQuery').value.trim().toLowerCase();
  if (!q) return;

  let foundKey = null;
  let foundData = null;

  for (const key in stonesDB) {
    const data = stonesDB[key];
    if (key.toLowerCase().includes(q) || data.name.toLowerCase().includes(q)) {
      foundKey = key;
      foundData = data;
      break;
    }
  }
  if (!foundKey) {
    for (const key in stonesDB) {
      const data = stonesDB[key];
      if (q.split(' ').some(w => w.length > 1 && data.name.toLowerCase().includes(w))) {
        foundKey = key;
        foundData = data;
        break;
      }
    }
  }

  if (foundKey) {
    activeStoneKey = foundKey;
    persistCurrentChat();
  }

  const resultBox = document.getElementById('searchResult');
  const titleEl = document.getElementById('searchStoneTitle');
  const detailsEl = document.getElementById('searchStoneDetails');
  const samplesContainer = document.getElementById('searchSamplesContainer');
  const samplesGrid = document.getElementById('searchSamplesGrid');

  if (!foundData) {
    titleEl.textContent = '❌ لم أجد هذا الحجر';
    detailsEl.innerHTML = '<p>الأنواع المتاحة: حجر حبش، حجر رخام أبيض، حجر رخام أزرق، حجر شيصر قصه، حجر شيصر رقمه.</p>';
    samplesContainer.classList.add('hidden');
    resultBox.classList.remove('hidden');
    return;
  }

  titleEl.textContent = foundData.name;
  detailsEl.innerHTML = `
    <p><strong>الخصائص:</strong> ${foundData.features}</p>
    <p><strong>المناطق:</strong> ${foundData.regions}</p>
    <p><strong>الاستخدامات:</strong> ${foundData.uses}</p>
    <p><strong>التمييز:</strong> ${foundData.diff}</p>
    <p><strong>السعر التقريبي:</strong> ${foundData.price || 'غير محدد'}</p>
  `;

  samplesGrid.innerHTML = '';
  if (foundData.samples && foundData.samples.length > 0) {
    foundData.samples.forEach(src => {
      const img = document.createElement('img');
      img.src = src;
      img.alt = foundData.name;
      img.onerror = () => { img.style.display = 'none'; };
      img.addEventListener('click', () => {
        modalImg.src = src;
        modal.classList.add('active');
      });
      samplesGrid.appendChild(img);
    });
    samplesContainer.classList.remove('hidden');
  } else {
    samplesContainer.classList.add('hidden');
  }
  resultBox.classList.remove('hidden');
}

document.getElementById('searchQuery').addEventListener('keypress', function(e) {
  if (e.key === 'Enter') searchStone();
});

document.getElementById('userQuestion').addEventListener('keypress', function(e) {
  if (e.key === 'Enter') askCustomQuestion();
});

init();