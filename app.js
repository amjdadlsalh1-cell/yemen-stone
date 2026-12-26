let model;
let stonesDB = {};
let currentStoneKey = null;
let chatLog = [];
const GROQ_KEY = "ضع_مفتاح_gsk_هنا"; // من console.groq.com/keys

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
    statusEl.style.color = '#1e7e34';
  } catch (error) {
    statusEl.textContent = '❌ خطأ في تحميل الملفات.';
    statusEl.style.color = '#c0392b';
    console.error(error);
  }
}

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
    statusEl.textContent = '⚠️ الصورة غير واضحة أو الحجر غير معروف.';
    resultCard.classList.add('hidden');
    return;
  }

  statusEl.textContent = '✅ تم التعرف على الحجر بنجاح!';
  currentStoneKey = bestMatch.className;
  chatLog = [];
  document.getElementById('chatHistory').innerHTML = '';
  displayStoneInfo(currentStoneKey, confidencePercent);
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

// ============ المحادثة ============
function addChatMessage(role, text) {
  const history = document.getElementById('chatHistory');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.textContent = text;
  history.appendChild(div);
  history.scrollTop = history.scrollHeight;
  chatLog.push({ role, text });
}

function askAgent(topic) {
  if (!currentStoneKey || !stonesDB[currentStoneKey]) return;
  const data = stonesDB[currentStoneKey];
  const question = topic === 'regions' ? 'أين يتواجد؟' :
                   topic === 'uses' ? 'ما هي استخداماته؟' :
                   'كيف أميزه عن غيره؟';
  addChatMessage('user', question);

  let answer = '';
  if (topic === 'regions') answer = `📍 يتواجد ${data.name} في: ${data.regions}`;
  if (topic === 'uses') answer = `🏗️ أبرز الاستخدامات: ${data.uses}`;
  if (topic === 'diff') answer = `🔎 كيف تميزه: ${data.diff}`;
  addChatMessage('assistant', answer);
}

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

  const d = stonesDB[currentStoneKey] || {};

  // 1) محاولة Groq API
  if (GROQ_KEY.startsWith('gsk_')) {
    try {
      const systemPrompt = `أنت خبير متخصص حصرياً في أحجار البناء اليمنية (حجر حبش، رخام أبيض، رخام أزرق، شيصر قصه، شيصر رقمه).
لا تجب على أي سؤال خارج هذا الموضوع. إذا سُئلت عن شيء آخر، اعتذر بلطف وقل إن تخصصك أحجار البناء اليمنية فقط.
أجب بالعربية باختصار (2-4 جمل) وبأسلوب خبير ميداني.`;

      const userPrompt = `الحجر الحالي: ${d.name || currentStoneKey}
الخصائص: ${d.features || ''}
المناطق: ${d.regions || ''}
الاستخدامات: ${d.uses || ''}
التمييز عن غيره: ${d.diff || ''}
سؤال المستخدم: ${q}`;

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
            { role: "user", content: userPrompt }
          ],
          max_tokens: 250,
          temperature: 0.4
        })
      });
      const result = await res.json();
      thinkingDiv.remove();
      const answer = result.choices?.[0]?.message?.content || 'لم أستطع الإجابة.';
      addChatMessage('assistant', answer);
      return;
    } catch (e) {
      thinkingDiv.remove();
    }
  }

  // 2) ردود محلية احتياطية
  thinkingDiv.remove();
  if (q.includes('أين') || q.includes('منطقة') || q.includes('محافظة') || q.includes('يوجد')) {
    addChatMessage('assistant', `📍 يتواجد ${d.name || ''} في: ${d.regions || 'غير محدد'}`);
  } else if (q.includes('استخدام') || q.includes('يصلح') || q.includes('بناء') || q.includes('درج')) {
    addChatMessage('assistant', `🏗️ أبرز الاستخدامات: ${d.uses || 'غير محدد'}`);
  } else if (q.includes('فرق') || q.includes('تمييز') || q.includes('مقارنة') || q.includes('جودة')) {
    addChatMessage('assistant', `🔎 كيف تميزه: ${d.diff || 'غير محدد'}`);
  } else {
    addChatMessage('assistant', `بخصوص ${d.name || ''}: ${d.features || ''} ويتواجد في ${d.regions || ''}.`);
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

document.getElementById('searchQuery').addEventListener('keypress', function(e) {
  if (e.key === 'Enter') searchStone();
});

init();