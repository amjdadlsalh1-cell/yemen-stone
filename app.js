let model;
let stonesDB = {};
let currentStoneKey = null;
const API_URL = 'http://localhost:5000/ask';

const statusEl = document.getElementById('status');
const imageUpload = document.getElementById('imageUpload');
const stoneImage = document.getElementById('stoneImage');
const previewContainer = document.getElementById('previewContainer');
const resultCard = document.getElementById('resultCard');
const modal = document.getElementById('imageModal');
const modalImg = document.getElementById('modalImage');

modal.addEventListener('click', () => modal.classList.remove('active'));

async function init() {
  try {
    const response = await fetch('./stones.json');
    stonesDB = await response.json();
    model = await tmImage.load('./model/model.json', './model/metadata.json');
    statusEl.textContent = '✅ الوكيل جاهز! اختر صورة حجر أو ابحث بالاسم.';
    statusEl.style.color = '#27ae60';
  } catch (error) {
    statusEl.textContent = '❌ خطأ في تحميل الملفات. تأكد من مجلد model وملف stones.json';
    statusEl.style.color = '#c0392b';
    console.error(error);
  }
}

// رفع الصورة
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
  const predictions = await model.predict(stoneImage);
  predictions.sort((a, b) => b.probability - a.probability);
  const bestMatch = predictions[0];
  const confidencePercent = Math.round(bestMatch.probability * 100);

  if (confidencePercent < 65) {
    statusEl.textContent = '⚠️ الصورة غير واضحة أو الحجر غير معروف. حاول التصوير في إضاءة أفضل.';
    resultCard.classList.add('hidden');
    return;
  }

  statusEl.textContent = '✅ تم التعرف على الحجر بنجاح!';
  currentStoneKey = bestMatch.className;
  displayStoneInfo(currentStoneKey, confidencePercent);
}

function displayStoneInfo(key, confidence) {
  const data = stonesDB[key];
  const replyBox = document.getElementById('agentReply');
  replyBox.classList.add('hidden');

  if (!data) {
    document.getElementById('stoneTitle').textContent = key;
    document.getElementById('confidenceText').textContent = `نسبة التأكد: ${confidence}%`;
    document.getElementById('stoneDetails').textContent = 'لا توجد تفاصيل مسجلة لهذا الحجر.';
    document.getElementById('samplesContainer').classList.add('hidden');
  } else {
    document.getElementById('stoneTitle').textContent = data.name;
    document.getElementById('confidenceText').textContent = `نسبة التأكد: ${confidence}%`;
    document.getElementById('stoneDetails').innerHTML = `<p><strong>الخصائص:</strong> ${data.features}</p>`;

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

function askAgent(topic) {
  if (!currentStoneKey || !stonesDB[currentStoneKey]) return;
  const data = stonesDB[currentStoneKey];
  const replyBox = document.getElementById('agentReply');
  let answer = '';
  if (topic === 'regions') answer = `📍 يتواجد ${data.name} في: ${data.regions}`;
  if (topic === 'uses') answer = `🏗️ أبرز الاستخدامات: ${data.uses}`;
  if (topic === 'diff') answer = `🔎 كيف تميزه: ${data.diff}`;
  replyBox.textContent = answer;
  replyBox.classList.remove('hidden');
}

async function askCustomQuestion() {
  const q = document.getElementById('userQuestion').value.trim();
  if (!q) return;
  const replyBox = document.getElementById('agentReply');
  replyBox.classList.remove('hidden');
  replyBox.textContent = '⏳ جاري التفكير...';

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ question: q, stone: currentStoneKey }),
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    const data = await res.json();
    replyBox.textContent = data.answer || 'لم أستطع الإجابة.';
    return;
  } catch (e) {
    clearTimeout(timeoutId);
  }

  const data = stonesDB[currentStoneKey];
  if (!data) {
    replyBox.textContent = 'لا توجد معلومات كافية.';
    return;
  }

  if (q.includes('أين') || q.includes('منطقة') || q.includes('محافظة') || q.includes('يوجد')) {
    replyBox.textContent = `📍 يتواجد ${data.name} في: ${data.regions}`;
  } else if (q.includes('استخدام') || q.includes('يصلح') || q.includes('بناء') || q.includes('درج')) {
    replyBox.textContent = `🏗️ أبرز الاستخدامات: ${data.uses}`;
  } else if (q.includes('فرق') || q.includes('تمييز') || q.includes('مقارنة') || q.includes('جودة')) {
    replyBox.textContent = `🔎 كيف تميزه: ${data.diff}`;
  } else {
    replyBox.textContent = `بخصوص ${data.name}: ${data.features} ويتواجد في ${data.regions}.`;
  }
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

// السماح بالبحث بمفتاح Enter
document.getElementById('searchQuery').addEventListener('keypress', function(e) {
  if (e.key === 'Enter') searchStone();
});

init();