let model;
let stonesDB = {};
let currentStoneKey = null;   // الحجر المكتشف من الصورة
let activeStoneKey = null;    // آخر حجر يدور حوله الحديث (سياق المحادثة)
let chatLog = [];

// ⚠️ ضع مفتاح Groq الخاص بك هنا (يبدأ بـ gsk_) للحصول على حوار ذكي كامل.
// إذا تركته فارغاً أو لم يبدأ بـ gsk_، ستعمل الردود المحلية الذكية فقط.
const GROQ_KEY = "ضع_مفتاح_gsk_هنا";

const statusEl = document.getElementById('status');
const imageUpload = document.getElementById('imageUpload');
const stoneImage = document.getElementById('stoneImage');
const previewContainer = document.getElementById('previewContainer');
const resultCard = document.getElementById('resultCard');
const modal = document.getElementById('imageModal');
const modalImg = document.getElementById('modalImage');

modal.addEventListener('click', () => modal.classList.remove('active'));

// ============ تطبيع النص العربي ============
function normalizeArabic(str) {
  return str
    .replace(/[أإآا]/g, 'ا')
    .replace(/[ةه]/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u0652]/g, '')
    .toLowerCase()
    .trim();
}

// ============ التهيئة ============
async function init() {
  try {
    const response = await fetch('./stones.json');
    stonesDB = await response.json();
    model = await tmImage.load('./model/model.json', './model/metadata.json');
    statusEl.textContent = '✅ الوكيل جاهز! اختر صورة حجر أو ابحث بالاسم.';
    statusEl.style.color = '#1e7e34';
  } catch (error) {
    statusEl.textContent = '❌ خطأ في تحميل الملفات. تأكد من model وstones.json';
    statusEl.style.color = '#c0392b';
    console.error(error);
  }
}

// ============ رفع الصورة وتحليلها ============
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
    statusEl.textContent = '⚠️ الصورة غير واضحة أو الحجر غير معروف. حاول بإضاءة أفضل.';
    resultCard.classList.add('hidden');
    return;
  }

  statusEl.textContent = '✅ تم التعرف على الحجر بنجاح!';
  currentStoneKey = bestMatch.className;
  activeStoneKey = currentStoneKey;   // بدء سياق المحادثة من الحجر المكتشف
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

// ============ المحادثة والسجل ============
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
  const key = activeStoneKey || currentStoneKey;
  if (!key || !stonesDB[key]) return;
  const data = stonesDB[key];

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

  // مطابقة مرنة بالكلمات المفتاحية
  if (t.includes('حبش')) return 'habash';
  if (t.includes('رخام') && t.includes('ابيض')) return 'rukham_abyad';
  if (t.includes('رخام') && t.includes('ازرق')) return 'rukham_azraq';
  if (t.includes('قصه') || t.includes('قص')) return 'shisar_qissa';
  if (t.includes('رقمه') || t.includes('ترقيم') || t.includes('نقش')) return 'shisar_raqma';

  return null;
}

function detectQuestionType(q) {
  const t = normalizeArabic(q);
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

  // تحديث سياق الحجر إذا ذكر المستخدم اسم حجر في السؤال
  const detectedKey = detectStoneFromText(q);
  if (detectedKey) {
    activeStoneKey = detectedKey;
  }

  // الحجر المقصود: آخر حجر في السياق، وإلا الحجر المكتشف من الصورة
  const targetKey = activeStoneKey || currentStoneKey;
  const d = stonesDB[targetKey] || {};
  const qType = detectQuestionType(q);

  // --- 1) Groq API إن كان المفتاح صالحاً ---
  if (typeof GROQ_KEY === 'string' && GROQ_KEY.startsWith('gsk_')) {
    try {
      const systemPrompt = `أنت خبير ميداني يمني متخصص حصرياً في أحجار البناء اليمنية:
- حجر حبش
- حجر رخام أبيض
- حجر رخام أزرق
- حجر شيصر قصه
- حجر شيصر رقمه

قواعد:
1. أجب بالعربية بأسلوب خبير مختصر (3-5 جمل).
2. إذا ذكر المستخدم اسم حجر في سؤاله، أجب عن ذلك الحجر.
3. إذا لم يذكر اسم حجر، أجب عن الحجر الذي يدور حوله الحديث (الحجر المقصود أدناه).
4. إذا سأل عن الفروق أو المقارنة، قارن بين الأنواع المذكورة.
5. إذا طلب نصيحة/شراء/اختيار، أعطِ توصية واضحة مع سبب.
6. لا تخرج عن موضوع الأحجار اليمنية إطلاقاً.`;

      const contextInfo = `
معلومات الأنواع المتاحة (JSON):
${JSON.stringify(stonesDB)}

الحجر المكتشف من الصورة: ${currentStoneKey || 'غير محدد'}
سياق المحادثة (آخر حجر تم الحديث عنه): ${activeStoneKey || 'غير محدد'}
الحجر المقصود في هذا السؤال: ${targetKey}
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

  // --- 2) ردود محلية ذكية احتياطية ---
  thinkingDiv.remove();
  let reply = '';

  if (qType === 'compare') {
    const nq = normalizeArabic(q);
    const mentioned = Object.keys(stonesDB).filter(k => {
      const name = normalizeArabic(stonesDB[k].name).replace('حجر ', '');
      return nq.includes(name) || nq.includes(k.toLowerCase());
    });
    if (mentioned.length >= 2) {
      const [a, b] = mentioned.map(k => stonesDB[k]);
      reply = `🔎 الفرق بين ${a.name} و${b.name}:\n- ${a.name}: ${a.diff}\n- ${b.name}: ${b.diff}`;
    } else {
      reply = `🔎 ${d.diff || 'يرجى تحديد الحجرين للمقارنة.'}`;
    }
  } else if (qType === 'advice') {
    const nq = normalizeArabic(q);
    const isCoastal = nq.includes('ساحل') || nq.includes('عدن') || nq.includes('مكلا') || nq.includes('حديده');
    const isMountain = nq.includes('صنعاء') || nq.includes('اب') || nq.includes('تعز') || nq.includes('ذمار') || nq.includes('جبال');
    if (isCoastal) {
      reply = `💡 في المناطق الساحلية الرطبة، أنصح بـ «حجر حبش» أو «رخام أزرق» لمقاومتهما الرطوبة، وتجنب الرخام الأبيض الناعم في الواجهات الخارجية.`;
    } else if (isMountain) {
      reply = `💡 في المناطق الجبلية الباردة، «حجر حبش» ممتاز للعزل، و«رخام أبيض» للواجهات الفاخرة، و«شيصر» للبناء الاقتصادي المتين.`;
    } else {
      reply = `💡 نصيحتي: للبناء المتين الاقتصادي اختر «شيصر قصه»، للواجهات الفاخرة «رخام أبيض»، وللمقاومة والخشونة «حجر حبش». حدد منطقتك واستخدامك لأعطيك توصية أدق.`;
    }
  } else if (qType === 'regions') {
    reply = `📍 يتواجد ${d.name || ''} في: ${d.regions || 'غير محدد'}`;
  } else if (qType === 'uses') {
    reply = `🏗️ أبرز الاستخدامات: ${d.uses || 'غير محدد'}`;
  } else if (qType === 'features') {
    reply = `🪨 خصائص ${d.name || ''}: ${d.features || 'غير محدد'}`;
  } else {
    reply = `بخصوص ${d.name || ''}: ${d.features || ''} ويتواجد في ${d.regions || ''}.`;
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
    activeStoneKey = foundKey; // تحديث سياق المحادثة عند البحث عن حجر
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