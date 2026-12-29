// ==========================================
// 1. ИНИЦИАЛИЗАЦИЯ И FIREBASE
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyD0-Rjbm8_eMx9wWaDu2NJQA1M_WX06Hnw",
  authDomain: "my-dictionary-24f0b.firebaseapp.com",
  databaseURL: "https://my-dictionary-24f0b-default-rtdb.firebaseio.com",
  projectId: "my-dictionary-24f0b",
  storageBucket: "my-dictionary-24f0b.firebasestorage.app",
  messagingSenderId: "233923444556",
  appId: "1:233923444556:web:b2497d99e5e375b26f59e9",
  measurementId: "G-10GY4QSFX3"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

let currentUser = localStorage.getItem('my_dict_user') || null;
let isRegisterMode = false;

let dictionary = [];
let categories = [];
let selectedFormTags = [];
let selectedWordIds = [];
let translateTimer = null;
let currentVariants = [];

let duplicateMode = 'none';
let activeSearchQuery = '';
let showOnlyDuplicates = false;

let currentSortColumn = 'id';
let currentSortDirection = 'desc';

let lastEditedWordId = null;
let categoryVisibility = JSON.parse(localStorage.getItem('my_category_visibility')) || {};

let currentPage = 1;
let pageSize = 20;

let columnVisibility = JSON.parse(localStorage.getItem('my_column_visibility')) || {
    en: true, mainRu: true, extraRu: true, context: true, image: true, tags: true, actions: true
};

function togglePopBlock(blockId) {
    const block = document.getElementById(blockId);
    if (!block) return;
    const isHidden = block.style.display === 'none' || block.style.display === '';
    block.style.display = isHidden ? 'block' : 'none';
}

function toggleAuthMode(e) {
    if (e) e.preventDefault();
    isRegisterMode = !isRegisterMode;
    const title = document.getElementById('authTitle');
    const btn = document.getElementById('btnAuthAction');
    const text = document.getElementById('authToggleText');
    const link = document.getElementById('authToggleLink');
    const passInput = document.getElementById('authPassword');
    const errEl = document.getElementById('authError');
    if (errEl) { errEl.innerText = ''; errEl.style.display = 'none'; }

    if (isRegisterMode) {
        title.innerText = '📝 Регистрация';
        btn.innerText = 'Создать аккаунт';
        text.innerText = 'Уже есть аккаунт?';
        link.innerText = 'Войти';
        if (passInput) passInput.setAttribute('autocomplete', 'new-password');
    } else {
        title.innerText = '🔑 Вход в словарь';
        btn.innerText = 'Войти';
        text.innerText = 'Нет аккаунта?';
        link.innerText = 'Зарегистрироваться';
        if (passInput) passInput.setAttribute('autocomplete', 'current-password');
    }
}

async function handleAuthSubmit(event) {
    if (event) event.preventDefault();
    const loginInput = document.getElementById('authLogin').value.trim().toLowerCase();
    const passwordInput = document.getElementById('authPassword').value.trim();
    const errEl = document.getElementById('authError');
    const btn = document.getElementById('btnAuthAction');

    errEl.innerText = '';
    errEl.style.display = 'none';

    if (!loginInput || !passwordInput) {
        errEl.innerText = 'Заполните логин и пароль!';
        errEl.style.display = 'block';
        return;
    }

    if (btn) btn.disabled = true;

    try {
        const passwordHash = await hashPassword(passwordInput);
        const userRef = db.ref(`users_db/${loginInput}`);
        const snapshot = await userRef.once('value');
        const userData = snapshot.val();

        if (isRegisterMode) {
            if (userData) {
                errEl.innerText = 'Пользователь уже существует!';
                errEl.style.display = 'block';
                return;
            }
            await userRef.set({ password: passwordHash, createdAt: Date.now() });
            setCurrentUser(loginInput);
        } else {
            if (!userData || userData.password !== passwordHash) {
                errEl.innerText = 'Неверный логин или пароль!';
                errEl.style.display = 'block';
                return;
            }
            setCurrentUser(loginInput);
        }
    } catch (err) {
        console.error('Ошибка авторизации:', err);
        errEl.innerText = `Ошибка подключения к базе: ${err && err.message ? err.message : 'проверьте правила Firebase и интернет'}`;
        errEl.style.display = 'block';
    } finally {
        if (btn) btn.disabled = false;
    }
}

function setCurrentUser(username) {
    currentUser = username;
    localStorage.setItem('my_dict_user', username);
    document.getElementById('authModal').style.display = 'none';
    document.getElementById('currentUserLabel').innerText = username;
    attachUserListeners();
}

function logoutUser() { localStorage.removeItem('my_dict_user'); currentUser = null; location.reload(); }

function attachUserListeners() {
    if (!currentUser) return;
    db.ref(`users_data/${currentUser}/dictionary`).on('value', (snapshot) => {
        const data = snapshot.val();
        dictionary = data ? (Array.isArray(data) ? data : Object.values(data)) : [];
        dictionary.sort((a, b) => b.id - a.id);
        renderWords();
        populateGameTagFilters(true);
        renderDictionaryTagFilters();
        renderBulkTagSelect();
        renderAlphabetBar();
    });

    db.ref(`users_data/${currentUser}/categories`).on('value', (snapshot) => {
        const data = snapshot.val();
        if (data) {
            categories = data;
        } else {
            categories = [
                { id: 1, name: 'Уровень', tags: ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'] },
                { id: 2, name: 'Часть речи', tags: ['noun', 'verb', 'adjective', 'adverb', 'preposition', 'pronoun', 'conjunction'] },
                { id: 3, name: 'Тематика', tags: ['работа', 'путешествия', 'разговорное', 'it'] },
                { id: 4, name: 'Статус', tags: ['учу', 'знаю', 'на повторении'] },
                { id: 5, name: 'Категория 5', tags: ['new'] }
            ];
            db.ref(`users_data/${currentUser}/categories`).set(categories);
        }
        renderCategoriesUI();
        renderDictionaryTagFilters();
        renderCategoryVisibilityCheckboxes();
        renderBulkTagSelect();
        populateGameTagFilters(true);
    });
}

function saveAndRender() {
    if (!currentUser) return;
    const dictObject = {};
    dictionary.forEach(item => { dictObject[item.id] = item; });
    db.ref(`users_data/${currentUser}/dictionary`).set(dictObject);
}

function saveCategories() {
    if (!currentUser) return;
    db.ref(`users_data/${currentUser}/categories`).set(categories);
}

if (currentUser) {
    document.getElementById('authModal').style.display = 'none';
    document.getElementById('currentUserLabel').innerText = currentUser;
    attachUserListeners();
}

// ==========================================
// 2. НАВИГАЦИЯ И ПАГИНАЦИЯ
// ==========================================
function renderCategoryVisibilityCheckboxes() {
    const bar = document.getElementById('categoryVisibilityBar');
    if (!bar) return;
    bar.innerHTML = '';
    categories.forEach(cat => {
        if (categoryVisibility[cat.id] === undefined) categoryVisibility[cat.id] = true;
        const label = document.createElement('label');
        label.innerHTML = `<input type="checkbox" ${categoryVisibility[cat.id] ? 'checked' : ''} onchange="toggleCategoryVisibility(${cat.id}, this.checked)"> ${cat.name}`;
        bar.appendChild(label);
    });
}

function toggleCategoryVisibility(catId, isVisible) {
    categoryVisibility[catId] = isVisible;
    localStorage.setItem('my_category_visibility', JSON.stringify(categoryVisibility));
    renderWords();
}

function toggleFormCard() {
    const card = document.getElementById('formCard');
    const text = document.getElementById('toggleFormText');
    const icon = document.getElementById('toggleFormIcon');
    const isHidden = card.style.display === 'none';
    card.style.display = isHidden ? 'block' : 'none';
    if (text) text.innerText = isHidden ? 'Свернуть форму' : 'Добавить слово';
    if (icon) icon.innerText = isHidden ? '➖' : '➕';
}

function switchTab(tab) {
    if (tab === 'dictionary') {
        document.getElementById('viewDictionary').style.display = 'block';
        document.getElementById('viewTrainer').style.display = 'none';
        document.getElementById('tabDict').classList.add('active');
        document.getElementById('tabTrain').classList.remove('active');
        renderWords();
    } else {
        document.getElementById('viewDictionary').style.display = 'none';
        document.getElementById('viewTrainer').style.display = 'block';
        document.getElementById('tabTrain').classList.add('active');
        document.getElementById('tabDict').classList.remove('active');
        populateGameTagFilters(true);
    }
}

function changePageSize(select) {
    const customInp = document.getElementById('customPageSizeInput');
    if (select.value === 'custom') {
        customInp.style.display = 'inline-block';
        customInp.focus();
    } else {
        customInp.style.display = 'none';
        pageSize = select.value === 'all' ? dictionary.length : parseInt(select.value);
        currentPage = 1;
        renderWords();
    }
}

function applyCustomPageSize(input) {
    const val = parseInt(input.value);
    if (!isNaN(val) && val > 0) { pageSize = val; currentPage = 1; renderWords(); }
}

function goToPage(page) {
    const total = getTotalPages();
    if (page < 1) page = 1;
    if (page > total) page = total;
    currentPage = page;
    renderWords();
}

function jumpToManualPage() {
    const input = document.getElementById('manualPageInput');
    if (!input) return;
    const pageNum = parseInt(input.value);
    if (!isNaN(pageNum)) { goToPage(pageNum); input.value = ''; }
}

function getTotalPages() {
    const filtered = getFilteredWords();
    if (pageSize === 'all' || pageSize >= filtered.length) return 1;
    return Math.ceil(filtered.length / pageSize);
}

function renderAlphabetBar() {
    const bar = document.getElementById('alphabetBar');
    if (!bar) return;
    bar.innerHTML = '';
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    letters.forEach(char => {
        const btn = document.createElement('button');
        btn.className = 'alphabet-btn';
        btn.innerText = char;
        btn.onclick = () => scrollToLetter(char);
        bar.appendChild(btn);
    });
}

function scrollToLetter(letter) {
    const filtered = getFilteredWords();
    const index = filtered.findIndex(w => (w.en || '').toUpperCase().startsWith(letter));
    if (index !== -1) {
        currentPage = Math.floor(index / (pageSize === 'all' ? filtered.length : pageSize)) + 1;
        renderWords();
        setTimeout(() => {
            const row = document.getElementById(`word-row-${filtered[index].id}`);
            if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
    }
}

function speak(text, rate = 0.9) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-GB';
    utterance.rate = rate;
    window.speechSynthesis.speak(utterance);
}

function speakRu(text) {
    if (!('speechSynthesis' in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ru-RU';
    window.speechSynthesis.speak(utterance);
}

// ==========================================
// 2B. РАБОТА С ИЗОБРАЖЕНИЯМИ (ЗАГРУЗКА, ОБРЕЗКА, ПОИСК)
// ==========================================
function setWordImagePreview(dataUrl) {
    const hidden = document.getElementById('wordImageData');
    const box = document.getElementById('wordImagePreviewBox');
    const img = document.getElementById('wordImagePreview');
    if (hidden) hidden.value = dataUrl || '';
    if (dataUrl) {
        if (img) img.src = dataUrl;
        if (box) box.style.display = 'flex';
    } else {
        if (img) img.src = '';
        if (box) box.style.display = 'none';
    }
}

function clearWordImage() {
    setWordImagePreview('');
    const fileInp = document.getElementById('wordImageFile');
    if (fileInp) fileInp.value = '';
}

function processImageSourceToDataUrl(source, maxSize = 240, cropSquare = true) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                let sx = 0, sy = 0, sWidth = img.width, sHeight = img.height;

                if (cropSquare && img.width && img.height) {
                    const side = Math.min(img.width, img.height);
                    sx = Math.floor((img.width - side) / 2);
                    sy = Math.floor((img.height - side) / 2);
                    sWidth = side;
                    sHeight = side;
                }

                let targetW = maxSize;
                let targetH = maxSize;
                if (!cropSquare && img.width && img.height) {
                    if (img.width >= img.height) {
                        targetW = Math.min(maxSize, img.width);
                        targetH = Math.round((img.height / img.width) * targetW);
                    } else {
                        targetH = Math.min(maxSize, img.height);
                        targetW = Math.round((img.width / img.height) * targetH);
                    }
                }

                canvas.width = Math.max(1, targetW);
                canvas.height = Math.max(1, targetH);
                ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', 0.72));
            } catch (err) {
                reject(err);
            }
        };
        img.onerror = reject;

        if (source instanceof Blob || source instanceof File) {
            const reader = new FileReader();
            reader.onload = () => { img.src = reader.result; };
            reader.onerror = reject;
            reader.readAsDataURL(source);
        } else {
            img.src = source;
        }
    });
}

async function handleWordImageFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
        const dataUrl = await processImageSourceToDataUrl(file, 240, true);
        setWordImagePreview(dataUrl);
    } catch (e) {
        alert('Не удалось обработать изображение.');
    }
}

document.addEventListener('paste', async (e) => {
    const formCard = document.getElementById('formCard');
    if (!formCard || formCard.style.display === 'none') return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
                e.preventDefault();
                try {
                    const dataUrl = await processImageSourceToDataUrl(file, 240, true);
                    setWordImagePreview(dataUrl);
                } catch (_) {}
            }
            break;
        }
    }
});

let lastSearchedWord = '';
let imageSearchOffset = 0;

async function findImageUrlByWord(word, offsetIndex = 0) {
    const query = encodeURIComponent(word.trim());
    const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${query}&gsrlimit=6&prop=imageinfo&iiprop=url&iiurlwidth=240&format=json&origin=*`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
    const candidates = pages
        .map(p => (p.imageinfo && p.imageinfo[0] && (p.imageinfo[0].thumburl || p.imageinfo[0].url)) || '')
        .filter(u => u && !/\.svg$/i.test(u));
    if (candidates.length === 0) return null;
    return candidates[offsetIndex % candidates.length];
}

async function searchImageForCurrentWord(nextVariant = false) {
    const word = document.getElementById('englishWord').value.trim();
    if (!word) { alert('Сначала введите слово (EN)!'); return; }
    if (word.toLowerCase() !== lastSearchedWord) {
        lastSearchedWord = word.toLowerCase();
        imageSearchOffset = 0;
    } else if (nextVariant) {
        imageSearchOffset++;
    }

    try {
        const imgUrl = await findImageUrlByWord(word, imageSearchOffset);
        if (!imgUrl) {
            alert('Подходящая картинка не найдена. Попробуйте загрузить файл или вставить через Ctrl+V.');
            return;
        }
        const dataUrl = await processImageSourceToDataUrl(imgUrl, 240, true);
        setWordImagePreview(dataUrl);
    } catch (e) {
        alert('Не удалось загрузить картинку по слову.');
    }
}

// ==========================================
// 3. БЫСТРОЕ РЕДАКТИРОВАНИЕ ТЕГОВ
// ==========================================
let editingWordIdForTags = null;
let currentEditingWordTags = [];

function openQuickTagModal(wordId) {
    const item = dictionary.find(w => w.id === wordId);
    if (!item) return;
    editingWordIdForTags = wordId;
    currentEditingWordTags = item.tags ? [...item.tags] : [];

    document.getElementById('quickTagWordTitle').innerText = `${item.en} — ${item.mainRu || item.ru || ''}`;
    document.getElementById('quickTagModal').style.display = 'flex';
    renderQuickTagCategoriesUI();
}

function closeQuickTagModal() {
    document.getElementById('quickTagModal').style.display = 'none';
    editingWordIdForTags = null;
}

function renderQuickTagCategoriesUI() {
    const container = document.getElementById('quickTagCategoriesContainer');
    if (!container) return;
    container.innerHTML = '';

    categories.forEach(cat => {
        const box = document.createElement('div');
        box.style.marginBottom = '6px';
        box.innerHTML = `<strong style="font-size: 11px; color: #1e293b;">${cat.name}:</strong>`;
        const chipsWrap = document.createElement('div');
        chipsWrap.className = 'tags-selector';

        cat.tags.forEach(tag => {
            const isSelected = currentEditingWordTags.includes(tag);
            const chip = document.createElement('div');
            chip.className = `tag-chip ${isSelected ? 'selected' : ''}`;
            chip.innerText = `#${tag}`;
            chip.onclick = () => {
                if (currentEditingWordTags.includes(tag)) {
                    currentEditingWordTags = currentEditingWordTags.filter(t => t !== tag);
                } else {
                    currentEditingWordTags.push(tag);
                }
                renderQuickTagCategoriesUI();
            };
            chipsWrap.appendChild(chip);
        });
        box.appendChild(chipsWrap);
        container.appendChild(box);
    });
}

function saveQuickTagChanges() {
    if (!editingWordIdForTags) return;
    dictionary = dictionary.map(w => {
        if (w.id === editingWordIdForTags) {
            return { ...w, tags: [...currentEditingWordTags] };
        }
        return w;
    });
    saveAndRender();
    closeQuickTagModal();
    renderWords();
}

// ==========================================
// 4. ТЕГИ В ФОРМЕ СЛОВАРЯ
// ==========================================
function editCategoryName(catId) {
    const cat = categories.find(c => c.id === catId);
    if (!cat) return;
    const newName = prompt('Новое название категории:', cat.name);
    if (newName && newName.trim()) { cat.name = newName.trim(); saveCategories(); }
}

function addTagToCategory(catId, customTag = null) {
    const input = document.getElementById(`inputCatTag_${catId}`);
    const tag = (customTag || (input ? input.value : '')).trim().toLowerCase().replace(/^#/, '');
    if (!tag) return;
    const cat = categories.find(c => c.id === catId);
    if (cat && !cat.tags.includes(tag)) {
        cat.tags.push(tag);
        if (input) input.value = '';
        saveCategories();
        renderCategoriesUI();
        renderBulkCategoriesUI();
        populateGameTagFilters(true);
        renderDictionaryTagFilters();
    }
}

function removeTagFromCategory(catId, tag, event) {
    if (event) event.stopPropagation();
    if (!confirm(`Вы действительно хотите удалить тег #${tag}? Это действие затронет категории.`)) return;
    const cat = categories.find(c => c.id === catId);
    if (cat) {
        cat.tags = cat.tags.filter(t => t !== tag);
        selectedFormTags = selectedFormTags.filter(t => t !== tag);
        saveAndRender();
        saveCategories();
        renderFormSelectedTags();
        populateGameTagFilters(true);
        renderDictionaryTagFilters();
    }
}

function toggleFormTag(tag) {
    if (selectedFormTags.includes(tag)) selectedFormTags = selectedFormTags.filter(t => t !== tag);
    else selectedFormTags.push(tag);
    renderCategoriesUI(); renderFormSelectedTags();
}

function renderCategoriesUI() {
    const grid = document.getElementById('categoriesGrid');
    if (!grid) return;
    grid.innerHTML = '';
    categories.forEach(cat => {
        const catBox = document.createElement('div');
        catBox.className = 'cat-box';
        let tagsHtml = cat.tags.map(tag => `
            <div class="tag-chip ${selectedFormTags.includes(tag) ? 'selected' : ''}" onclick="toggleFormTag('${tag}')">
                #${tag} <button type="button" class="tag-del-btn" onclick="removeTagFromCategory(${cat.id}, '${tag}', event)">✕</button>
            </div>
        `).join('');

        catBox.innerHTML = `
            <div class="cat-header">
                <div class="cat-title">${cat.name}</div>
                <button type="button" class="btn-edit-cat" onclick="editCategoryName(${cat.id})">✏</button>
            </div>
            <div class="tags-selector">${tagsHtml}</div>
            <div class="add-tag-inline"><input type="text" id="inputCatTag_${cat.id}" placeholder="Тег"><button type="button" onclick="addTagToCategory(${cat.id})">+</button></div>
        `;
        grid.appendChild(catBox);
    });
}

function renderFormSelectedTags() {
    const container = document.getElementById('selectedWordTags');
    if (!container) return;
    container.innerHTML = '';
    selectedFormTags.forEach(tag => {
        const chip = document.createElement('div');
        chip.className = 'tag-chip selected';
        chip.innerText = `#${tag} ✕`;
        chip.onclick = () => toggleFormTag(tag);
        container.appendChild(chip);
    });
}

// ==========================================
// 5. АВТОПЕРЕВОД И СОХРАНЕНИЕ СЛОВА
// ==========================================
let lastFetchedData = null;

function cleanText(text) { return text.toLowerCase().replace(/^[a-я]\.\s*/gi, '').trim(); }

async function fetchWordDetails(word) {
    try {
        const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ru&dt=t&dt=bd&q=${encodeURIComponent(word)}`);
        if (!res.ok) return null;
        const data = await res.json();
        let variants = [];
        let detectedPos = '';
        
        if (data[1] && Array.isArray(data[1])) {
            data[1].forEach(block => {
                if (block[0]) {
                    const posStr = block[0].toLowerCase();
                    if (posStr.includes('noun') || posStr.includes('существительное')) detectedPos = 'noun';
                    else if (posStr.includes('verb') || posStr.includes('глагол')) detectedPos = 'verb';
                    else if (posStr.includes('adjective') || posStr.includes('прилагательное')) detectedPos = 'adjective';
                    else if (posStr.includes('adverb') || posStr.includes('наречие')) detectedPos = 'adverb';
                    else if (posStr.includes('pronoun') || posStr.includes('местоимение')) detectedPos = 'pronoun';
                    else if (posStr.includes('preposition') || posStr.includes('предлог')) detectedPos = 'preposition';
                    else if (posStr.includes('conjunction') || posStr.includes('союз')) detectedPos = 'conjunction';
                }
                if (block[1]) block[1].forEach(t => { const tr = cleanText(t); if (tr && !variants.includes(tr)) variants.push(tr); });
            });
        }
        if (data[0] && data[0][0] && data[0][0][0] && variants.length === 0) {
            variants.push(cleanText(data[0][0][0]));
        }
        return { mainRu: variants[0] || '', extraRu: variants.slice(1).join(', '), pos: detectedPos, allVariants: variants };
    } catch (e) { return null; }
}

function refreshWordData() { autoTranslate(true); }

function handleEnglishInput() {
    const word = document.getElementById('englishWord').value.trim().toLowerCase();
    const dupBox = document.getElementById('duplicateWarning');
    const dupDetails = document.getElementById('duplicateDetails');
    if (dupBox) dupBox.style.display = 'none';
    if (!word) { autoTranslate(); return; }

    const editId = document.getElementById('editWordId').value;
    const existing = dictionary.find(item => item.en.toLowerCase() === word && item.id !== parseInt(editId));
    if (existing && dupBox && dupDetails) {
        dupDetails.innerText = `Перевод: «${existing.mainRu || existing.ru}»`;
        dupBox.style.display = 'block';
    }
    autoTranslate();
}

function autoTranslate(forceRefresh = false) {
    if (document.getElementById('editWordId').value !== "" && !forceRefresh) return;
    clearTimeout(translateTimer);
    const word = document.getElementById('englishWord').value.trim();
    const sugBox = document.getElementById('suggestionsBox');
    if (!word) return;

    translateTimer = setTimeout(async () => {
        const details = await fetchWordDetails(word);
        if (!details) return;
        lastFetchedData = details;
        currentVariants = details.allVariants;

        if (sugBox) {
            sugBox.innerHTML = '';
            currentVariants.forEach((v, i) => {
                const chip = document.createElement('div');
                chip.className = i === 0 ? 'sug-chip' : 'sug-chip sug-chip-extra';
                chip.innerText = v;
                chip.onclick = () => addTranslationOption(v, i === 0);
                sugBox.appendChild(chip);
            });
        }

        if (forceRefresh || !document.getElementById('mainTranslation').value.trim()) {
            document.getElementById('mainTranslation').value = details.mainRu;
        }

        if (details.pos) {
            categories.forEach(cat => {
                if (cat.name.toLowerCase().includes('часть речи')) {
                    cat.tags.forEach(t => {
                        if (details.pos === t && !selectedFormTags.includes(t)) {
                            selectedFormTags.push(t);
                        }
                    });
                }
            });
            renderCategoriesUI();
            renderFormSelectedTags();
        }
    }, 350);
}

function addTranslationOption(text, isMain) {
    if (isMain) document.getElementById('mainTranslation').value = text;
    else {
        const extra = document.getElementById('extraTranslations');
        extra.value = extra.value ? extra.value + ', ' + text : text;
    }
}

function addAllExtraTranslations() {
    if (!lastFetchedData || !lastFetchedData.allVariants) return;
    const extras = lastFetchedData.allVariants.slice(1);
    const extraField = document.getElementById('extraTranslations');
    if (extras.length > 0) {
        extraField.value = extras.join(', ');
    }
}

function setDuplicateAction(action) { if (action === 'replace') alert('Режим замены выбран.'); }

async function translateEnToRu(text) {
    try {
        const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ru&dt=t&q=${encodeURIComponent(text)}`);
        if (!res.ok) return '';
        const data = await res.json();
        if (data && Array.isArray(data[0])) {
            return data[0].map(part => part[0]).join('').trim();
        }
        return '';
    } catch (_) {
        return '';
    }
}

async function fetchRealExamples(word, maxCount = 2) {
    try {
        const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.trim())}`);
        if (!res.ok) return [];
        const data = await res.json();
        if (!Array.isArray(data)) return [];

        const rawExamples = [];
        const lowerWord = word.trim().toLowerCase();

        data.forEach(entry => {
            if (!Array.isArray(entry.meanings)) return;
            entry.meanings.forEach(meaning => {
                if (!Array.isArray(meaning.definitions)) return;
                meaning.definitions.forEach(def => {
                    if (def.example && def.example.toLowerCase().includes(lowerWord)) {
                        const cleanEx = def.example.trim();
                        if (!rawExamples.includes(cleanEx)) rawExamples.push(cleanEx);
                    }
                });
            });
        });

        rawExamples.sort((a, b) => Math.abs(a.length - 65) - Math.abs(b.length - 65));
        return rawExamples.slice(0, maxCount);
    } catch (_) {
        return [];
    }
}

function buildFallbackExamplesByPos(word, mainRu, pos) {
    if (pos === 'noun') {
        return [
            `Yesterday our family talked about the new ${word} we bought at the store. — Вчера наша семья говорила о новом слове «${mainRu}», которое мы купили в магазине.`,
            `Everyone noticed the ${word} right away as soon as they entered the room. — Все сразу заметили «${mainRu}», как только вошли в комнату.`
        ];
    }
    if (pos === 'verb') {
        return [
            `If we want to finish on time, we should ${word} carefully step by step. — Если мы хотим закончить вовремя, нам следует «${mainRu}» внимательно шаг за шагом.`,
            `She tried to ${word} every day for a week to get a better result. — Она старалась «${mainRu}» каждый день в течение недели, чтобы получить лучший результат.`
        ];
    }
    if (pos === 'adjective') {
        return [
            `The trip was so ${word} that everyone still remembers it with a smile. — Поездка была настолько «${mainRu}», что все до сих пор вспоминают её с улыбкой.`,
            `He chose the most ${word} option available because it suited his plans best. — Он выбрал самый «${mainRu}» вариант из доступных, потому что он лучше всего подходил его планам.`
        ];
    }
    return [
        `In this situation, "${word}" describes something specific in our daily life. — В этой ситуации «${mainRu}» описывает нечто конкретное в повседневной жизни.`
    ];
}

async function buildExamplesText(word, mainRu, pos = '') {
    const realExamples = await fetchRealExamples(word, 2);
    if (realExamples.length > 0) {
        const lines = [];
        for (let i = 0; i < realExamples.length; i++) {
            const enSent = realExamples[i];
            const ruSent = await translateEnToRu(enSent);
            lines.push(`${i + 1}. ${enSent}${ruSent ? ` — ${ruSent}` : ''}`);
        }
        return lines.join('\n');
    }
    const fallbacks = buildFallbackExamplesByPos(word, mainRu || word, pos);
    return fallbacks.map((text, i) => `${i + 1}. ${text}`).join('\n');
}

async function generateAIExamples() {
    const word = document.getElementById('englishWord').value.trim();
    const mainRu = document.getElementById('mainTranslation').value.trim() || word;
    const contextInput = document.getElementById('contextInput');
    if (!word || !contextInput) return;

    const btn = document.querySelector('.btn-ai');
    const oldBtnText = btn ? btn.innerText : '';
    if (btn) { btn.disabled = true; btn.innerText = '⏳ Ищем примеры...'; }

    try {
        const pos = (lastFetchedData && lastFetchedData.pos) || '';
        contextInput.value = await buildExamplesText(word, mainRu, pos);
    } finally {
        if (btn) { btn.disabled = false; btn.innerText = oldBtnText; }
    }
}

async function fillAllWordDataAuto() {
    const wordInput = document.getElementById('englishWord');
    const word = wordInput ? wordInput.value.trim() : '';
    if (!word) { alert('Введите слово (EN)!'); return; }

    const btn = document.getElementById('btnFillAllAuto');
    const oldText = btn ? btn.innerText : '';
    if (btn) { btn.disabled = true; btn.innerText = '⏳ Заполняем...'; }

    try {
        const details = await fetchWordDetails(word);
        let mainRu = document.getElementById('mainTranslation').value.trim();

        if (details) {
            lastFetchedData = details;
            currentVariants = details.allVariants || [];
            const sugBox = document.getElementById('suggestionsBox');
            if (sugBox) {
                sugBox.innerHTML = '';
                currentVariants.forEach((v, i) => {
                    const chip = document.createElement('div');
                    chip.className = i === 0 ? 'sug-chip' : 'sug-chip sug-chip-extra';
                    chip.innerText = v;
                    chip.onclick = () => addTranslationOption(v, i === 0);
                    sugBox.appendChild(chip);
                });
            }
            if (details.mainRu) {
                mainRu = details.mainRu;
                document.getElementById('mainTranslation').value = details.mainRu;
            }
            if (details.extraRu) {
                document.getElementById('extraTranslations').value = details.extraRu;
            }
            if (details.pos) {
                categories.forEach(cat => {
                    if (cat.name.toLowerCase().includes('часть речи')) {
                        cat.tags.forEach(t => {
                            if (details.pos === t && !selectedFormTags.includes(t)) selectedFormTags.push(t);
                        });
                    }
                });
                renderCategoriesUI();
                renderFormSelectedTags();
            }
        }

        const pos = (details && details.pos) || (lastFetchedData && lastFetchedData.pos) || '';
        document.getElementById('contextInput').value = await buildExamplesText(word, mainRu || word, pos);

        const imgDataInput = document.getElementById('wordImageData');
        if (!imgDataInput || !imgDataInput.value) {
            const imgUrl = await findImageUrlByWord(word, 0);
            if (imgUrl) {
                try {
                    const dataUrl = await processImageSourceToDataUrl(imgUrl, 240, true);
                    setWordImagePreview(dataUrl);
                } catch (_) {}
            }
        }
    } finally {
        if (btn) { btn.disabled = false; btn.innerText = oldText; }
    }
}

function saveWord() {
    const idInput = document.getElementById('editWordId').value;
    const en = document.getElementById('englishWord').value.trim();
    const mainRu = document.getElementById('mainTranslation').value.trim();
    const extraRu = document.getElementById('extraTranslations').value.trim();
    const context = document.getElementById('contextInput').value.trim();
    const image = document.getElementById('wordImageData').value || '';

    if (!en || !mainRu) { alert('Заполните слово и перевод!'); return; }

    const numericId = idInput ? parseInt(idInput) : Date.now();
    if (idInput) {
        dictionary = dictionary.map(item => item.id === numericId ? { ...item, en, mainRu, extraRu, context, image, tags: [...selectedFormTags] } : item);
    } else {
        dictionary.unshift({ id: numericId, en, mainRu, extraRu, context, image, tags: [...selectedFormTags] });
    }

    lastEditedWordId = numericId;
    saveAndRender(); resetForm();
    document.getElementById('formCard').style.display = 'none';
}

function editWord(id) {
    lastEditedWordId = id;
    const item = dictionary.find(w => w.id === id);
    if (!item) return;
    document.getElementById('formCard').style.display = 'block';
    document.getElementById('editWordId').value = item.id;
    document.getElementById('englishWord').value = item.en;
    document.getElementById('mainTranslation').value = item.mainRu || item.ru || '';
    document.getElementById('extraTranslations').value = item.extraRu || '';
    document.getElementById('contextInput').value = item.context || '';
    setWordImagePreview(item.image || '');
    const sugBox = document.getElementById('suggestionsBox');
    if (sugBox) sugBox.innerHTML = '';
    lastFetchedData = null;
    currentVariants = [];
    selectedFormTags = item.tags ? [...item.tags] : [];
    renderCategoriesUI(); renderFormSelectedTags();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function deleteWord(id) {
    if (confirm('Удалить слово?')) { dictionary = dictionary.filter(item => item.id !== id); saveAndRender(); }
}

function resetForm() {
    document.getElementById('editWordId').value = '';
    document.getElementById('englishWord').value = '';
    document.getElementById('mainTranslation').value = '';
    document.getElementById('extraTranslations').value = '';
    document.getElementById('contextInput').value = '';
    const sugBox = document.getElementById('suggestionsBox');
    if (sugBox) sugBox.innerHTML = '';
    const dupBox = document.getElementById('duplicateWarning');
    if (dupBox) dupBox.style.display = 'none';
    const dupDetails = document.getElementById('duplicateDetails');
    if (dupDetails) dupDetails.innerText = '';
    lastFetchedData = null;
    currentVariants = [];
    clearWordImage();
    selectedFormTags = [];
    renderCategoriesUI(); renderFormSelectedTags();
}

// ==========================================
// 6. ТАБЛИЦА СЛОВАРЯ
// ==========================================
function toggleDuplicateFilter() {
    showOnlyDuplicates = !showOnlyDuplicates;
    const btn = document.getElementById('btnDuplicateFilter');
    if (showOnlyDuplicates) { btn.style.background = '#ef4444'; btn.style.color = '#fff'; }
    else { btn.style.background = ''; btn.style.color = ''; }
    currentPage = 1; renderWords();
}

function getFilteredWords() {
    const t1 = document.getElementById('singleTagFilter1') ? document.getElementById('singleTagFilter1').value : '';
    const t2 = document.getElementById('singleTagFilter2') ? document.getElementById('singleTagFilter2').value : '';
    const t3 = document.getElementById('singleTagFilter3') ? document.getElementById('singleTagFilter3').value : '';

    let result = dictionary.filter(item => {
        const matchEn = (item.en || '').toLowerCase().includes(activeSearchQuery);
        const matchRu = (item.mainRu || item.ru || '').toLowerCase().includes(activeSearchQuery);
        const matchText = matchEn || matchRu;
        
        const tags = item.tags || [];
        const m1 = (!t1 || tags.includes(t1));
        const m2 = (!t2 || tags.includes(t2));
        const m3 = (!t3 || tags.includes(t3));

        return matchText && m1 && m2 && m3;
    });

    if (showOnlyDuplicates) {
        const enCounts = {};
        dictionary.forEach(w => {
            const cleanEn = (w.en || '').toLowerCase().trim();
            enCounts[cleanEn] = (enCounts[cleanEn] || 0) + 1;
        });
        result = result.filter(w => enCounts[(w.en || '').toLowerCase().trim()] > 1);
    }

    return result.sort((a, b) => {
        let valA, valB;
        if (currentSortColumn === 'tags') {
            valA = (a.tags || []).join(', ').toLowerCase();
            valB = (b.tags || []).join(', ').toLowerCase();
        } else {
            valA = (a[currentSortColumn] || '').toString().toLowerCase();
            valB = (b[currentSortColumn] || '').toString().toLowerCase();
        }
        if (valA < valB) return currentSortDirection === 'asc' ? -1 : 1;
        if (valA > valB) return currentSortDirection === 'asc' ? 1 : -1;
        return 0;
    });
}

function renderTableHeaders() {
    const tr = document.getElementById('tableHeaderRow');
    if (!tr) return;
    let html = `<th style="width: 30px;"></th>`;
    html += `<th class="th-sortable" onclick="sortBy('en')">Слово (EN)</th>`;
    html += `<th class="th-sortable" onclick="sortBy('mainRu')">Перевод</th>`;
    if (columnVisibility.extraRu) html += `<th>Доп. переводы</th>`;
    if (columnVisibility.context) html += `<th>Контекст</th>`;
    if (columnVisibility.image) html += `<th>Фото</th>`;
    if (columnVisibility.tags) html += `<th class="th-sortable" onclick="sortBy('tags')">Теги</th>`;
    if (columnVisibility.actions) html += `<th class="th-sortable" onclick="sortBy('id')">Действия</th>`;
    tr.innerHTML = html;
}

function renderDictionaryTagFilters() {
    ['singleTagFilter1', 'singleTagFilter2', 'singleTagFilter3'].forEach((selId, index) => {
        const sel = document.getElementById(selId);
        if (!sel) return;
        let tags = new Set();
        dictionary.forEach(w => { if (w.tags) w.tags.forEach(t => tags.add(t)); });
        const defaultText = index === 0 ? '-- Все теги --' : '-- Не выбран --';
        sel.innerHTML = `<option value="">${defaultText}</option>`;
        tags.forEach(t => { sel.innerHTML += `<option value="${t}">#${t}</option>`; });
    });
}

function applyFilters() {
    activeSearchQuery = document.getElementById('searchInput').value.toLowerCase().trim();
    currentPage = 1; renderWords();
}

function resetFilters() {
    document.getElementById('searchInput').value = '';
    if (document.getElementById('singleTagFilter1')) document.getElementById('singleTagFilter1').value = '';
    if (document.getElementById('singleTagFilter2')) document.getElementById('singleTagFilter2').value = '';
    if (document.getElementById('singleTagFilter3')) document.getElementById('singleTagFilter3').value = '';
    activeSearchQuery = ''; showOnlyDuplicates = false;
    document.getElementById('btnDuplicateFilter').style.background = '';
    currentPage = 1; renderWords();
}

function sortBy(column) {
    if (currentSortColumn === column) currentSortDirection = currentSortDirection === 'asc' ? 'desc' : 'asc';
    else { currentSortColumn = column; currentSortDirection = 'asc'; }
    renderWords();
}

function toggleColumnVisibility() {
    for (let key in columnVisibility) {
        const cb = document.getElementById(`col_${key}`);
        if (cb) columnVisibility[key] = cb.checked;
    }
    localStorage.setItem('my_column_visibility', JSON.stringify(columnVisibility));
    renderWords();
}

function updateColumnCheckboxes() {
    for (let key in columnVisibility) {
        const cb = document.getElementById(`col_${key}`);
        if (cb) cb.checked = columnVisibility[key];
    }
}

function toggleSelectAll(checked) {
    const filtered = getFilteredWords();
    selectedWordIds = checked ? filtered.map(w => w.id) : [];
    renderWords();
}

function toggleSelectWord(id) {
    if (selectedWordIds.includes(id)) selectedWordIds = selectedWordIds.filter(i => i !== id);
    else selectedWordIds.push(id);
    updateBulkUI();
}

function updateBulkUI() {
    document.getElementById('selectedCount').innerText = selectedWordIds.length;
    document.getElementById('bulkActionsBox').style.display = selectedWordIds.length > 0 ? 'flex' : 'none';
}

function renderWords() {
    renderTableHeaders();
    const tbody = document.getElementById('dictTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const filtered = getFilteredWords();
    const totalPages = getTotalPages();
    if (currentPage > totalPages) currentPage = totalPages || 1;

    const start = (currentPage - 1) * (pageSize === 'all' ? filtered.length : pageSize);
    const end = pageSize === 'all' ? filtered.length : start + pageSize;
    const pageItems = filtered.slice(start, end);

    document.getElementById('pageInfoLabel').innerText = `Стр. ${currentPage} из ${totalPages || 1} (Всего: ${filtered.length})`;

    if (pageItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:#888; padding:20px;">Слов не найдено</td></tr>';
        return;
    }

    pageItems.forEach(item => {
        const isChecked = selectedWordIds.includes(item.id);
        let tagsHtml = '';
        if (item.tags) {
            tagsHtml = item.tags.filter(t => {
                const cat = categories.find(c => c.tags && c.tags.includes(t));
                return !cat || categoryVisibility[cat.id] !== false;
            }).map(t => `<span class="tag">#${t}</span>`).join('');
        }

        const tr = document.createElement('tr');
        tr.id = `word-row-${item.id}`;
        let html = `<td><input type="checkbox" class="word-checkbox" ${isChecked ? 'checked' : ''} onchange="toggleSelectWord(${item.id})"></td>`;
        
        if (columnVisibility.en) html += `<td><strong>${item.en}</strong> <button class="btn-audio" onclick="speak('${item.en}')">🔊</button></td>`;
        if (columnVisibility.mainRu) html += `<td style="color:#27ae60; font-weight:600;">${item.mainRu || item.ru || ''}</td>`;
        if (columnVisibility.extraRu) html += `<td><div class="cell-scrollable">${item.extraRu || ''}</div></td>`;
        if (columnVisibility.context) html += `<td><div class="cell-scrollable">${item.context || ''}</div></td>`;
        if (columnVisibility.image) {
            html += `<td>${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb">` : '<span style="color:#94a3b8; font-size:11px;">—</span>'}</td>`;
        }
        if (columnVisibility.tags) html += `<td><div class="tags">${tagsHtml}</div></td>`;
        if (columnVisibility.actions) html += `<td><div class="actions"><button class="btn-action" style="background:#0284c7;" onclick="openQuickTagModal(${item.id})">✏</button><button class="btn-action btn-edit" onclick="editWord(${item.id})">⚙️</button><button class="btn-action btn-delete" onclick="deleteWord(${item.id})">🗑️</button></div></td>`;

        tr.innerHTML = html;
        tbody.appendChild(tr);
    });
    updateBulkUI();
}

// ==========================================
// 7. МАССОВОЕ ДОБАВЛЕНИЕ И ЭКСПОРТ/ИМПОРТ (С ПОДДЕРЖКОЙ КАРТИНОК)
// ==========================================
let bulkSelectedTags = ['new'];

function openBulkAddModal() {
    document.getElementById('bulkAddModal').style.display = 'flex';
    document.getElementById('bulkWordsTextarea').value = '';
    const filesInp = document.getElementById('bulkImagesInput');
    if (filesInp) filesInp.value = '';
    const autoImg = document.getElementById('bulkAutoFetchImage');
    if (autoImg) autoImg.checked = false;
    document.getElementById('bulkAddProgress').style.display = 'none';
    bulkSelectedTags = ['new'];
    renderBulkCategoriesUI();
}

function closeBulkAddModal() { document.getElementById('bulkAddModal').style.display = 'none'; }

function renderBulkCategoriesUI() {
    const container = document.getElementById('bulkCategoriesContainer');
    if (!container) return;
    container.innerHTML = '';

    categories.forEach(cat => {
        const box = document.createElement('div');
        box.style.marginBottom = '8px';
        box.innerHTML = `<strong style="font-size: 12px; color: #1e293b;">${cat.name}:</strong>`;
        
        const chipsWrap = document.createElement('div');
        chipsWrap.className = 'tags-selector';

        cat.tags.forEach(tag => {
            const isSelected = bulkSelectedTags.includes(tag);
            const chip = document.createElement('div');
            chip.className = `tag-chip ${isSelected ? 'selected' : ''}`;
            chip.innerText = `#${tag}`;
            chip.onclick = () => {
                if (bulkSelectedTags.includes(tag)) bulkSelectedTags = bulkSelectedTags.filter(t => t !== tag);
                else bulkSelectedTags.push(tag);
                renderBulkCategoriesUI();
            };
            chipsWrap.appendChild(chip);
        });

        const customTagInputRow = document.createElement('div');
        customTagInputRow.className = 'add-tag-inline';
        customTagInputRow.style.marginTop = '4px';
        customTagInputRow.innerHTML = `
            <input type="text" id="bulkCustomTag_${cat.id}" placeholder="+ Свой тег в ${cat.name}">
            <button type="button" onclick="addCustomBulkTag(${cat.id})">+</button>
        `;

        box.appendChild(chipsWrap);
        box.appendChild(customTagInputRow);
        container.appendChild(box);
    });

    const preview = document.getElementById('bulkSelectedTagsPreview');
    if (preview) {
        preview.innerHTML = bulkSelectedTags.map(t => `<span class="tag-chip selected">#${t}</span>`).join('');
    }
}

function addCustomBulkTag(catId) {
    const input = document.getElementById(`bulkCustomTag_${catId}`);
    if (!input) return;
    const tag = input.value.trim().toLowerCase().replace(/^#/, '');
    if (!tag) return;
    addTagToCategory(catId, tag);
    if (!bulkSelectedTags.includes(tag)) bulkSelectedTags.push(tag);
    renderBulkCategoriesUI();
}

async function processBulkWordsAdd() {
    const raw = document.getElementById('bulkWordsTextarea').value;
    if (!raw.trim()) { alert('Введите слова!'); return; }
    const entries = raw.split(/[\n,]+/).map(w => w.trim()).filter(w => w);
    if (entries.length === 0) return;

    const autoFetchImgEl = document.getElementById('bulkAutoFetchImage');
    const autoFetchImg = autoFetchImgEl ? !!autoFetchImgEl.checked : true;
    const attachedFiles = Array.from((document.getElementById('bulkImagesInput') && document.getElementById('bulkImagesInput').files) || []);
    const fileMap = {};
    for (const f of attachedFiles) {
        const baseName = f.name.replace(/\.[^.]+$/, '').trim().toLowerCase();
        if (baseName) fileMap[baseName] = f;
        fileMap[f.name.trim().toLowerCase()] = f;
    }

    const progBox = document.getElementById('bulkAddProgress');
    const progText = document.getElementById('bulkAddProgressText');
    progBox.style.display = 'block';

    for (let i = 0; i < entries.length; i++) {
        progText.innerText = `${i + 1}/${entries.length}`;
        const parts = entries[i].split('|').map(s => s.trim());
        const en = parts[0].toLowerCase();
        const imgHint = parts[1] || '';

        const generateExamples = !!(document.getElementById('bulkGenerateExamples') && document.getElementById('bulkGenerateExamples').checked);
        const details = await fetchWordDetails(en);
        const mainRu = details ? details.mainRu : '';
        const extraRu = details ? details.extraRu : '';
        const pos = (details && details.pos) || '';
        const context = generateExamples ? await buildExamplesText(en, mainRu || en, pos) : '';

        let imageData = '';
        try {
            if (imgHint && fileMap[imgHint.toLowerCase()]) {
                imageData = await processImageSourceToDataUrl(fileMap[imgHint.toLowerCase()], 240, true);
            } else if (fileMap[en]) {
                imageData = await processImageSourceToDataUrl(fileMap[en], 240, true);
            } else if (imgHint && /^https?:\/\//i.test(imgHint)) {
                imageData = await processImageSourceToDataUrl(imgHint, 240, true);
            } else if (autoFetchImg) {
                const foundUrl = await findImageUrlByWord(en, 0);
                if (foundUrl) imageData = await processImageSourceToDataUrl(foundUrl, 240, true);
            }
        } catch (_) {
            imageData = '';
        }

        let wordTags = [...bulkSelectedTags];
        if (details && details.pos) {
            categories.forEach(cat => {
                if (cat.name.toLowerCase().includes('часть речи')) {
                    cat.tags.forEach(t => {
                        if (details.pos === t && !wordTags.includes(t)) wordTags.push(t);
                    });
                }
            });
        }

        dictionary.unshift({ id: Date.now() + i, en, mainRu, extraRu, context, image: imageData, tags: wordTags });
        await new Promise(r => setTimeout(r, 100));
    }

    progBox.style.display = 'none';
    closeBulkAddModal();
    saveAndRender();
    alert('Массовое добавление завершено!');
}

function applyBulkTag(action) {
    const tag = document.getElementById('bulkTagSelect').value;
    if (!tag || selectedWordIds.length === 0) return;
    dictionary = dictionary.map(item => {
        if (selectedWordIds.includes(item.id)) {
            let tags = item.tags ? [...item.tags] : [];
            if (action === 'add' && !tags.includes(tag)) tags.push(tag);
            if (action === 'remove') tags = tags.filter(t => t !== tag);
            return { ...item, tags };
        }
        return item;
    });
    saveAndRender(); renderWords();
}

function applyBulkDelete() {
    if (selectedWordIds.length === 0 || !confirm('Удалить выбранные?')) return;
    dictionary = dictionary.filter(item => !selectedWordIds.includes(item.id));
    selectedWordIds = [];
    saveAndRender(); renderWords();
}

function renderBulkTagSelect() {
    const sel = document.getElementById('bulkTagSelect');
    if (!sel) return;
    sel.innerHTML = '<option value="">-- Тег --</option>';
    let tags = new Set();
    categories.forEach(c => c.tags.forEach(t => tags.add(t)));
    tags.forEach(t => sel.innerHTML += `<option value="${t}">#${t}</option>`);
}

function exportToExcel() {
    if (dictionary.length === 0) { alert('Словарь пуст!'); return; }
    const data = dictionary.map(item => ({
        'Слово (EN)': item.en,
        'Основной перевод': item.mainRu || item.ru || '',
        'Доп. переводы': item.extraRu || '',
        'Примеры / Контекст': item.context || '',
        'Изображение': item.image || '',
        'Теги': item.tags ? item.tags.join(', ') : ''
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Словарь');
    XLSX.writeFile(wb, 'My_Dictionary.xlsx');
}

function importFromExcel(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async function(e) {
        try {
            const data = new Uint8Array(e.target.result);
            const wb = XLSX.read(data, { type: 'array' });
            const jsonRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
            let count = 0;
            for (let idx = 0; idx < jsonRows.length; idx++) {
                const row = jsonRows[idx];
                const en = (row['Слово (EN)'] || row['Word'] || '').toString().trim();
                const mainRu = (row['Основной перевод'] || row['Translation'] || '').toString().trim();
                if (en && mainRu) {
                    const tagsRaw = (row['Теги'] || '').toString();
                    const tags = tagsRaw.split(',').map(t => t.trim().toLowerCase().replace(/^#/, '')).filter(t => t);
                    let imageData = '';
                    const imgRaw = (row['Изображение'] || row['Image'] || '').toString().trim();
                    if (imgRaw) {
                        try {
                            imageData = await processImageSourceToDataUrl(imgRaw, 240, true);
                        } catch (_) {
                            imageData = '';
                        }
                    }
                    dictionary.unshift({
                        id: Date.now() + idx,
                        en,
                        mainRu,
                        extraRu: row['Доп. переводы'] || '',
                        context: row['Примеры / Контекст'] || '',
                        image: imageData,
                        tags
                    });
                    count++;
                }
            }
            saveAndRender();
            alert(`Импортировано слов: ${count}`);
        } catch(err) { alert('Ошибка чтения файла Excel.'); }
    };
    reader.readAsArrayBuffer(file);
}

// ==========================================
// 8. ТРЕНАЖЕР И ИГРЫ
// ==========================================
let activeGame = { mode: '', words: [], currentIndex: 0, errors: [], correctWords: [], repeatWords: [], userAnswers: {}, direction: 'both', sprintTimer: null, timeLeft: 60, score: 0 };
let gameSelectedWordIds = [];
let trainerPoolWords = [];
let trainerSelectedIds = [];
let audioStreamTimeoutId = null;
let gameAdvanceTimeoutId = null;
let isTrainerSetupCollapsed = false;
let isStepLocked = false;

function recordUserAnswer(wordId, answerText) {
    if (!wordId) return;
    activeGame.userAnswers[wordId] = (answerText ?? '').toString().trim();
    updateLessonLiveStats();
}

function updateLessonLiveStats() {
    const total = activeGame.words.length;
    const isSprint = activeGame.mode === 'sprint';
    const remaining = isSprint
        ? Math.max(0, activeGame.timeLeft)
        : Math.max(0, total - Math.min(activeGame.currentIndex, total));
    const correctCount = activeGame.correctWords.length;
    const wrongCount = activeGame.errors.length;

    const totalEl = document.getElementById('statTotalWords');
    const remEl = document.getElementById('statRemainingWords');
    const corrEl = document.getElementById('statCorrectWords');
    const wrongEl = document.getElementById('statWrongWords');

    if (totalEl) totalEl.innerText = total;
    if (remEl) {
        remEl.innerText = isSprint ? `${remaining} сек` : remaining;
    }
    if (corrEl) corrEl.innerText = correctCount;
    if (wrongEl) wrongEl.innerText = wrongCount;
}

function clearGameTimers() {
    if (audioStreamTimeoutId) { clearTimeout(audioStreamTimeoutId); audioStreamTimeoutId = null; }
    if (gameAdvanceTimeoutId) { clearTimeout(gameAdvanceTimeoutId); gameAdvanceTimeoutId = null; }
    if (activeGame.sprintTimer) { clearInterval(activeGame.sprintTimer); activeGame.sprintTimer = null; }
}

function populateGameTagFilters(preserveSelection = true) {
    const tagCounts = {};
    dictionary.forEach(w => {
        if (Array.isArray(w.tags)) {
            w.tags.forEach(t => {
                const cleanTag = String(t).trim();
                if (cleanTag) tagCounts[cleanTag] = (tagCounts[cleanTag] || 0) + 1;
            });
        }
    });

    const sortedTags = Object.keys(tagCounts).sort();

    ['gameTagFilter1', 'gameTagFilter2', 'gameTagFilter3'].forEach((selId, index) => {
        const sel = document.getElementById(selId);
        if (!sel) return;

        const prevValue = preserveSelection ? sel.value : 'all';
        const defaultText = index === 0 ? 'Все слова словаря' : '-- Не выбран --';
        sel.innerHTML = `<option value="all">${defaultText}</option>`;

        sortedTags.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t;
            opt.textContent = `#${t} (${tagCounts[t]} шт.)`;
            sel.appendChild(opt);
        });

        if (prevValue && (prevValue === 'all' || sortedTags.includes(prevValue))) {
            sel.value = prevValue;
        } else {
            sel.value = 'all';
        }
    });

    onGameTagChanged(preserveSelection);
}

function onGameTagChanged(preserveSelection = false) {
    const el1 = document.getElementById('gameTagFilter1');
    const el2 = document.getElementById('gameTagFilter2');
    const el3 = document.getElementById('gameTagFilter3');

    const t1 = el1 ? el1.value : 'all';
    const t2 = el2 ? el2.value : 'all';
    const t3 = el3 ? el3.value : 'all';

    const prevSelectedSet = new Set(trainerSelectedIds.map(id => String(id)));

    trainerPoolWords = dictionary.filter(w => {
        const tags = Array.isArray(w.tags) ? w.tags.map(t => String(t).trim()) : [];
        const m1 = (t1 === 'all' || !t1 || tags.includes(t1));
        const m2 = (t2 === 'all' || !t2 || tags.includes(t2));
        const m3 = (t3 === 'all' || !t3 || tags.includes(t3));
        return m1 && m2 && m3;
    });

    if (preserveSelection && prevSelectedSet.size > 0) {
        const kept = trainerPoolWords
            .filter(w => prevSelectedSet.has(String(w.id)))
            .map(w => String(w.id));
        trainerSelectedIds = kept.length > 0 ? kept : trainerPoolWords.map(w => String(w.id));
    } else {
        trainerSelectedIds = trainerPoolWords.map(w => String(w.id));
    }

    renderTrainerChecklist();
}

function toggleTrainerSetupCollapse() {
    isTrainerSetupCollapsed = !isTrainerSetupCollapsed;
    const content = document.getElementById('trainerSetupContent');
    const btn = document.getElementById('btnToggleSetupCollapse');
    if (content) content.style.display = isTrainerSetupCollapsed ? 'none' : 'grid';
    if (btn) btn.innerText = isTrainerSetupCollapsed ? '◀ Развернуть настройки' : '🔽 Свернуть настройки';
}

function renderTrainerChecklist() {
    const container = document.getElementById('trainerWordChecklist');
    const selectedLabel = document.getElementById('trainerSelectedCountLabel');
    const totalLabel = document.getElementById('trainerTotalCountLabel');
    if (!container) return;

    const chkSel = document.getElementById('chkShowSelected');
    const chkUnsel = document.getElementById('chkShowUnselected');
    const showSelected = chkSel ? chkSel.checked : true;
    const showUnselected = chkUnsel ? chkUnsel.checked : true;

    const selectedSet = new Set(trainerSelectedIds.map(id => String(id)));

    const filteredPool = trainerPoolWords.filter(w => {
        const isSel = selectedSet.has(String(w.id));
        if (isSel && !showSelected) return false;
        if (!isSel && !showUnselected) return false;
        return true;
    });

    if (selectedLabel) selectedLabel.innerText = trainerSelectedIds.length;
    if (totalLabel) totalLabel.innerText = trainerPoolWords.length;

    if (filteredPool.length === 0) {
        container.innerHTML = '<em style="font-size:11px; color:#888;">Нет слов по фильтру</em>';
        return;
    }

    container.innerHTML = '';
    filteredPool.forEach(w => {
        const idStr = String(w.id);
        const isChecked = selectedSet.has(idStr);

        const label = document.createElement('label');
        label.style.cssText = 'display: flex; align-items: center; gap: 6px; font-size: 11px; background: #fff; padding: 4px 6px; border-radius: 4px; border: 1px solid #e2e8f0; cursor: pointer;';

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = idStr;
        cb.checked = isChecked;
        cb.onchange = () => toggleTrainerWordSelection(idStr, cb.checked);

        const strong = document.createElement('strong');
        strong.textContent = w.en || '';

        const dash = document.createTextNode(' — ');

        const span = document.createElement('span');
        span.style.color = '#27ae60';
        span.textContent = w.mainRu || w.ru || '';

        label.appendChild(cb);
        label.appendChild(strong);
        label.appendChild(dash);
        label.appendChild(span);
        container.appendChild(label);
    });
}

function toggleTrainerWordSelection(id, checked) {
    const idStr = String(id);
    if (checked) {
        if (!trainerSelectedIds.map(String).includes(idStr)) {
            trainerSelectedIds.push(idStr);
        }
    } else {
        trainerSelectedIds = trainerSelectedIds.filter(i => String(i) !== idStr);
    }
    const label = document.getElementById('trainerSelectedCountLabel');
    if (label) label.innerText = trainerSelectedIds.length;
}

function selectAllTrainerWords(select) {
    trainerSelectedIds = select ? trainerPoolWords.map(w => String(w.id)) : [];
    renderTrainerChecklist();
}

function autoSelectTrainerWords(mode, count = 10) {
    if (trainerPoolWords.length === 0) return;
    if (mode === 'first') {
        trainerSelectedIds = trainerPoolWords.slice(0, count).map(w => String(w.id));
    } else if (mode === 'random') {
        const shuffled = [...trainerPoolWords].sort(() => Math.random() - 0.5);
        trainerSelectedIds = shuffled.slice(0, count).map(w => String(w.id));
    } else if (mode === 'from_index') {
        const start = Math.max(0, (parseInt(document.getElementById('trainerStartIndex').value, 10) || 1) - 1);
        const batch = Math.max(1, parseInt(document.getElementById('trainerBatchSize').value, 10) || 10);
        trainerSelectedIds = trainerPoolWords.slice(start, start + batch).map(w => String(w.id));
    }
    renderTrainerChecklist();
}

function startGame(mode) {
    if (trainerSelectedIds.length === 0) {
        alert('Отметьте хотя бы одно слово для тренировки!');
        return;
    }

    clearGameTimers();
    isStepLocked = false;
    gameSelectedWordIds = [];

    const selectedSet = new Set(trainerSelectedIds.map(id => String(id)));
    const selectedWords = trainerPoolWords.filter(w => selectedSet.has(String(w.id)));
    if (selectedWords.length === 0) {
        alert('Не найдены выбранные слова. Проверьте фильтр!');
        return;
    }
    selectedWords.sort(() => Math.random() - 0.5);

    const direction = document.getElementById('gameDirection').value;

    activeGame = {
        mode,
        words: selectedWords,
        currentIndex: 0,
        errors: [],
        correctWords: [],
        repeatWords: [],
        userAnswers: {},
        direction,
        sprintTimer: null,
        timeLeft: 60,
        score: 0
    };

    document.getElementById('gameSetupCard').style.display = 'none';
    document.getElementById('gamePlayArea').style.display = 'block';
    updateLessonLiveStats();
    renderGameStep();
}

function exitGame() {
    clearGameTimers();
    isStepLocked = false;
    if (typeof cleanupVoiceCapture === 'function') cleanupVoiceCapture();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    document.getElementById('gameSetupCard').style.display = 'block';
    document.getElementById('gamePlayArea').style.display = 'none';
}

function stopGameAndShowSummary() {
    clearGameTimers();
    isStepLocked = false;
    if (typeof cleanupVoiceCapture === 'function') cleanupVoiceCapture();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    showGameSummary();
}

function renderGameStep() {
    isStepLocked = false;
    updateLessonLiveStats();

    const container = document.getElementById('activeGameContainer');
    if (!container) return;

    const total = activeGame.words.length;
    const current = activeGame.currentIndex;

    const fill = document.getElementById('gameProgressFill');
    if (fill) fill.style.width = `${Math.min(100, total > 0 ? (current / total) * 100 : 100)}%`;

    if (current >= total && !['matching', 'matching_extra', 'sprint'].includes(activeGame.mode)) {
        showGameSummary();
        return;
    }

    if (activeGame.mode === 'flashcards') renderFlashcardsMode();
    else if (activeGame.mode === 'written') renderWrittenMode();
    else if (activeGame.mode === 'matching') renderMatchingMode(false);
    else if (activeGame.mode === 'matching_extra') renderMatchingMode(true);
    else if (activeGame.mode === 'audio_stream') renderAudioStreamMode();
    else if (activeGame.mode === 'audio_dictation') renderAudioDictationMode();
    else if (activeGame.mode === 'voice_check') renderVoiceCheckMode();
    else if (activeGame.mode === 'test_choice') renderTestChoiceMode();
    else if (activeGame.mode === 'test_fill') renderTestFillMode();
    else if (activeGame.mode === 'srs') renderSrsMode();
    else if (activeGame.mode === 'scramble') renderScrambleMode();
    else if (activeGame.mode === 'sprint') renderSprintMode();
}

// 1. Флеш-карточки
let isFlipped = false;
function renderFlashcardsMode() {
    const container = document.getElementById('activeGameContainer');
    const item = activeGame.words[activeGame.currentIndex];
    isFlipped = false;

    container.innerHTML = `
        <div class="trainer-card" onclick="isFlipped=!isFlipped; this.querySelector('#cardBack').style.display=isFlipped?'block':'none'; this.querySelector('#cardFront').style.display=isFlipped?'none':'block';">
            <div id="cardFront">
                ${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb-large" style="margin:0 auto 10px;">` : ''}
                <div class="trainer-word">${item.en}</div>
                <button class="btn-audio" onclick="event.stopPropagation(); speak('${item.en}')">🔊</button>
                <div class="trainer-hint">нажмите, чтобы перевернуть 🔄</div>
            </div>
            <div id="cardBack" style="display: none;">
                <div style="font-size: 22px; font-weight: bold; color: #27ae60;">${item.mainRu || item.ru || ''}</div>
                ${item.extraRu ? `<div style="font-size: 13px; color: #64748b; margin-top:4px;">${item.extraRu}</div>` : ''}
                ${item.context ? `<div style="font-size: 12px; color: #555; margin-top:8px;">💡 ${item.context}</div>` : ''}
            </div>
        </div>
        <div class="trainer-controls" style="max-width: 450px; margin: 12px auto 0 auto; display: flex; gap: 8px;">
            <button class="btn-dontknow" style="flex:1;" onclick="nextGameCard('error')">❌ Не знаю</button>
            <button class="btn-main" style="background:#f59e0b; flex:1; font-size:13px;" onclick="nextGameCard('repeat')">🔄 Повторить</button>
            <button class="btn-know" style="flex:1;" onclick="nextGameCard('know')">✅ Знаю</button>
        </div>
    `;
}

function nextGameCard(status) {
    if (isStepLocked) return;
    isStepLocked = true;
    const item = activeGame.words[activeGame.currentIndex];
    const labelMap = { know: 'Отмечено: Знаю', repeat: 'Отмечено: Повторить', error: 'Отмечено: Не знаю' };
    recordUserAnswer(item.id, labelMap[status] || status);

    if (status === 'know') activeGame.correctWords.push(item);
    else if (status === 'repeat') activeGame.repeatWords.push(item);
    else activeGame.errors.push(item);

    activeGame.currentIndex++;
    renderGameStep();
}

// 2. Письменный перевод
function renderWrittenMode() {
    const container = document.getElementById('activeGameContainer');
    const item = activeGame.words[activeGame.currentIndex];

    let isEnToRu = activeGame.direction === 'en-ru' ? true : (activeGame.direction === 'ru-en' ? false : Math.random() > 0.5);
    const promptText = isEnToRu ? item.en : (item.mainRu || item.ru || '');

    container.innerHTML = `
        <div class="card" style="text-align: center; max-width: 450px; margin: 0 auto;">
            <div style="color: #64748b; font-size: 13px;">${isEnToRu ? 'Переведите на русский:' : 'Переведите на английский:'}</div>
            ${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb-large" style="margin:8px auto 0;">` : ''}
            <div style="font-size: 26px; font-weight: bold; color: #2c3e50; margin: 12px 0;">
                ${promptText}
                ${isEnToRu ? `<button class="btn-audio" onclick="speak('${item.en}')">🔊</button>` : ''}
            </div>
            <input type="text" id="writtenAnswerInput" placeholder="Введите перевод..." style="font-size: 16px; text-align: center; margin-bottom: 12px;" autocomplete="off" onkeyup="if(event.key==='Enter') checkWrittenAnswer()">
            <button type="button" class="btn-main" id="btnCheckWritten" onclick="checkWrittenAnswer()">Проверить</button>
            <div id="writtenFeedback" style="display:none; margin-top:12px; padding:8px; border-radius:6px; font-weight:bold;"></div>
        </div>
    `;
    setTimeout(() => { const inp = document.getElementById('writtenAnswerInput'); if(inp) inp.focus(); }, 100);
}

function checkWrittenAnswer() {
    if (isStepLocked) return;
    const inp = document.getElementById('writtenAnswerInput');
    const fb = document.getElementById('writtenFeedback');
    const btn = document.getElementById('btnCheckWritten');
    if (!inp || !fb) return;

    const userVal = inp.value.trim();
    if (!userVal) {
        fb.style.background = '#fef3c7'; fb.style.color = '#92400e';
        fb.innerText = '⚠️ Введите ответ — пустое поле не принимается!';
        fb.style.display = 'block';
        inp.focus();
        return;
    }

    isStepLocked = true;
    inp.disabled = true;
    if (btn) btn.disabled = true;

    const lowerVal = userVal.toLowerCase();
    const item = activeGame.words[activeGame.currentIndex];
    recordUserAnswer(item.id, userVal);

    const allowed = [item.en, item.mainRu, item.ru, ...(item.extraRu ? item.extraRu.split(',') : [])].map(s => (s||'').trim().toLowerCase());

    if (allowed.includes(lowerVal)) {
        fb.style.background = '#d1fae5'; fb.style.color = '#065f46'; fb.innerText = '✨ Верно!';
        activeGame.correctWords.push(item);
    } else {
        fb.style.background = '#fee2e2'; fb.style.color = '#991b1b'; fb.innerText = `❌ Ошибка! Ответ: "${item.mainRu || item.ru}"`;
        activeGame.errors.push(item);
    }
    fb.style.display = 'block';

    gameAdvanceTimeoutId = setTimeout(() => { activeGame.currentIndex++; renderGameStep(); }, 1200);
}

// 3 & 4. Сопоставление пар
function renderMatchingMode(isExtra = false) {
    const container = document.getElementById('activeGameContainer');
    const words = activeGame.words;
    const leftList = [...words].sort(() => Math.random() - 0.5);
    const rightList = [...words].sort(() => Math.random() - 0.5);

    let html = `<div style="text-align:center; font-weight:bold; color:#0284c7; margin-bottom:8px;">${isExtra ? '🧩 Сопоставление (Дополнительные переводы)' : '🧩 Сопоставление (Основной перевод)'}</div>`;
    html += '<div class="matching-grid"><div class="matching-column">';
    
    leftList.forEach(w => html += `<button class="matching-btn" data-type="en" data-id="${w.id}" onclick="handleMatchingClick(this)">${w.en}</button>`);
    html += '</div><div class="matching-column">';
    
    rightList.forEach(w => {
        let textToShow = isExtra ? (w.extraRu || w.mainRu || w.ru) : (w.mainRu || w.ru);
        html += `<button class="matching-btn" data-type="ru" data-id="${w.id}" onclick="handleMatchingClick(this)">${textToShow}</button>`;
    });
    
    html += '</div></div>';
    container.innerHTML = html;
}

let selectedLeftBtn = null;
let selectedRightBtn = null;
function handleMatchingClick(btn) {
    if (btn.classList.contains('correct')) return;
    const type = btn.getAttribute('data-type');

    if (type === 'en') {
        document.querySelectorAll('.matching-btn[data-type="en"]').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected'); selectedLeftBtn = btn;
    } else {
        document.querySelectorAll('.matching-btn[data-type="ru"]').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected'); selectedRightBtn = btn;
    }

    if (selectedLeftBtn && selectedRightBtn) {
        const idLeft = parseInt(selectedLeftBtn.getAttribute('data-id'));
        const idRight = parseInt(selectedRightBtn.getAttribute('data-id'));
        const wordObj = activeGame.words.find(w => w.id === idLeft);

        if (idLeft === idRight) {
            recordUserAnswer(idLeft, selectedRightBtn.textContent.trim());
            selectedLeftBtn.className = 'matching-btn correct';
            selectedRightBtn.className = 'matching-btn correct';
            if (wordObj && !activeGame.correctWords.includes(wordObj)) activeGame.correctWords.push(wordObj);
            activeGame.currentIndex = activeGame.correctWords.length;
            updateLessonLiveStats();
            selectedLeftBtn = null; selectedRightBtn = null;
            if (document.querySelectorAll('.matching-btn.correct').length === activeGame.words.length * 2) {
                gameAdvanceTimeoutId = setTimeout(showGameSummary, 500);
            }
        } else {
            recordUserAnswer(idLeft, `Ошибочная пара: ${selectedRightBtn.textContent.trim()}`);
            selectedLeftBtn.classList.add('wrong'); selectedRightBtn.classList.add('wrong');
            if (wordObj && !activeGame.errors.includes(wordObj)) activeGame.errors.push(wordObj);
            updateLessonLiveStats();
            setTimeout(() => {
                if (selectedLeftBtn) selectedLeftBtn.classList.remove('selected', 'wrong');
                if (selectedRightBtn) selectedRightBtn.classList.remove('selected', 'wrong');
                selectedLeftBtn = null; selectedRightBtn = null;
            }, 500);
        }
    }
}

// 5. Аудио-погружение
function renderAudioStreamMode() {
    const container = document.getElementById('activeGameContainer');
    const item = activeGame.words[activeGame.currentIndex];

    container.innerHTML = `
        <div class="card" style="text-align: center; max-width: 450px; margin: 0 auto; padding: 25px;">
            <div style="font-size: 13px; color: #64748b;">🎧 Аудио-погружение</div>
            ${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb-large" style="margin:10px auto 0;">` : ''}
            <div style="font-size: 30px; font-weight: bold; color: #2c3e50; margin: 15px 0;">${item.en}</div>
            <div style="font-size: 20px; color: #10b981; margin-bottom: 20px;">${item.mainRu || item.ru}</div>
            <div id="audioStreamStatus" style="font-size: 13px; color: #0284c7; font-weight: bold;">Слушаем произношение...</div>
        </div>
    `;

    speak(item.en);
    audioStreamTimeoutId = setTimeout(() => {
        speakRu(item.mainRu || item.ru);
        audioStreamTimeoutId = setTimeout(() => {
            speak(item.en);
            audioStreamTimeoutId = setTimeout(() => {
                recordUserAnswer(item.id, 'Прослушано');
                if (!activeGame.correctWords.some(w => w.id === item.id)) activeGame.correctWords.push(item);
                activeGame.currentIndex++;
                renderGameStep();
            }, 2000);
        }, 1800);
    }, 1800);
}

// 6. Аудио-диктант
function renderAudioDictationMode() {
    const container = document.getElementById('activeGameContainer');
    const item = activeGame.words[activeGame.currentIndex];

    container.innerHTML = `
        <div class="card" style="text-align: center; max-width: 450px; margin: 0 auto; padding: 20px;">
            <div style="font-size: 13px; color: #64748b; margin-bottom: 10px;">🔊 Аудио-диктант</div>
            <button class="btn-main" style="width: 70px; height: 70px; border-radius: 50%; font-size: 24px; margin: 10px auto;" onclick="speak('${item.en}')">🔊</button>
            <input type="text" id="dictationInput" placeholder="Введите слово или перевод..." style="font-size: 16px; text-align: center; margin: 15px 0;" autocomplete="off" onkeyup="if(event.key==='Enter') checkDictationAnswer()">
            <button type="button" class="btn-main" id="btnCheckDictation" onclick="checkDictationAnswer()">Проверить</button>
            <div id="dictationFeedback" style="display:none; margin-top:12px; padding:8px; border-radius:6px; font-weight:bold;"></div>
        </div>
    `;
    setTimeout(() => { speak(item.en); const inp = document.getElementById('dictationInput'); if (inp) inp.focus(); }, 300);
}

function checkDictationAnswer() {
    if (isStepLocked) return;
    const inp = document.getElementById('dictationInput');
    const fb = document.getElementById('dictationFeedback');
    const btn = document.getElementById('btnCheckDictation');
    if (!inp || !fb) return;

    const userVal = inp.value.trim();
    if (!userVal) {
        fb.style.background = '#fef3c7'; fb.style.color = '#92400e';
        fb.innerText = '⚠️ Введите ответ — пустое поле не принимается!';
        fb.style.display = 'block';
        inp.focus();
        return;
    }

    isStepLocked = true;
    inp.disabled = true;
    if (btn) btn.disabled = true;

    const lowerVal = userVal.toLowerCase();
    const item = activeGame.words[activeGame.currentIndex];
    recordUserAnswer(item.id, userVal);

    const allowed = [item.en, item.mainRu, item.ru, ...(item.extraRu ? item.extraRu.split(',') : [])].map(s => (s||'').trim().toLowerCase());

    if (allowed.includes(lowerVal)) {
        fb.style.background = '#d1fae5'; fb.style.color = '#065f46'; fb.innerText = '✨ Отлично!';
        activeGame.correctWords.push(item);
    } else {
        fb.style.background = '#fee2e2'; fb.style.color = '#991b1b'; fb.innerText = `❌ Слово было: "${item.en}" (${item.mainRu || item.ru})`;
        activeGame.errors.push(item);
    }
    fb.style.display = 'block';

    gameAdvanceTimeoutId = setTimeout(() => { activeGame.currentIndex++; renderGameStep(); }, 1400);
}

// 7. Произношение: автостоп после паузы речи + сверка с оригиналом и переводом
let micAudioStream = null;
let voiceMediaRecorder = null;
let voiceAudioChunks = [];
let voiceAudioUrl = null;
let voiceRecognition = null;
let voiceTranscript = '';
let voiceTargetText = '';
let voiceTargetTranslation = '';
let voiceSilenceTimer = null;
let voiceRecognitionSupported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

function getVoiceTranslation(text, item) {
    const clean = String(text || '').trim().toLocaleLowerCase('en-GB');
    const candidates = [item, ...(Array.isArray(dictionary) ? dictionary : [])].filter(Boolean);
    const found = candidates.find(entry => String(entry.en || '').trim().toLocaleLowerCase('en-GB') === clean);
    return found ? (found.mainRu || found.ru || found.translation || '') : '';
}

function evaluatePronunciationMatch(heardText, targetEn, targetRu) {
    const heard = (heardText || '').toLowerCase().replace(/[^a-zа-яё\s'-]/gi, '').trim();
    const enClean = (targetEn || '').toLowerCase().replace(/[^a-z\s'-]/gi, '').trim();
    const ruClean = (targetRu || '').toLowerCase().replace(/[^а-яё\s'-]/gi, '').trim();
    if (!heard) {
        return { status: 'none', label: 'Речь не распознана — попробуйте произнести ещё раз.' };
    }
    if (enClean && (heard === enClean || heard.includes(enClean) || enClean.includes(heard))) {
        return { status: 'ok', label: `✅ Совпадает с оригиналом («${targetEn}»)` };
    }
    if (ruClean && (heard === ruClean || heard.includes(ruClean) || ruClean.includes(heard))) {
        return { status: 'ru', label: `ℹ️ Услышан русский перевод («${targetRu}») вместо «${targetEn}»` };
    }
    return { status: 'diff', label: `⚠️ Расхождение: услышано «${heardText}», цель — «${targetEn}» (${targetRu || 'без перевода'})` };
}

function renderVoiceCheckMode() {
    const container = document.getElementById('activeGameContainer');
    const item = activeGame.words[activeGame.currentIndex];
    voiceTargetText = item.en || '';
    voiceTargetTranslation = getVoiceTranslation(voiceTargetText, item);
    voiceTranscript = '';
    cleanupVoiceCapture();

    container.innerHTML = `
        <div class="card voice-practice-card" style="max-width:560px;margin:0 auto;padding:20px;">
            <div style="text-align:center;font-size:13px;color:#64748b;">🎙️ Произношение · British English</div>
            ${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb-large" style="margin:8px auto 0;">` : ''}
            <div id="voiceTargetDisplay" style="font-size:26px;font-weight:700;color:#1e293b;text-align:center;margin:12px 0;overflow-wrap:anywhere;"></div>
            <button type="button" class="btn-main" style="background:#0284c7;display:block;margin:0 auto 14px;" onclick="speak(voiceTargetText)">🔊 Прослушать образец</button>

            <div style="background:#f8fafc;padding:12px;border-radius:8px;border:1px solid #cbd5e1;margin-bottom:12px;">
                <label for="voicePhraseInput" style="margin:0 0 5px;">Можно заменить слово своей фразой</label>
                <div style="display:flex;gap:7px;flex-wrap:wrap;">
                    <input id="voicePhraseInput" type="text" placeholder="Введите слово или целую фразу" style="flex:1;min-width:180px;" value="">
                    <button type="button" class="btn" onclick="setVoicePracticePhrase()">Use phrase</button>
                </div>
                <div class="small" style="margin-top:4px;">Запись остановится автоматически через ~1.6 сек тишины после речи или по кнопке.</div>
            </div>

            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
                <button type="button" id="btnRecToggle" class="btn-main" style="background:#ef4444;flex:1;min-width:150px;" onclick="toggleMicRecording()">🎙️ Начать запись</button>
                <button type="button" class="btn" onclick="speak(voiceTargetText)">🔊 Повторить образец</button>
            </div>
            <div id="micStatus" role="status" aria-live="polite" style="font-size:13px;color:#0284c7;font-weight:600;margin-bottom:10px;">Нажмите «Начать запись» и произнесите слово или фразу.</div>

            <div style="border-top:1px solid #e2e8f0;padding-top:10px;margin-top:8px;">
                <strong>Что услышал компьютер и сверка</strong>
                <div id="voiceTranscript" style="background:#fff;border:1px solid #cbd5e1;border-radius:7px;padding:10px;min-height:42px;margin:6px 0;overflow-wrap:anywhere;color:#1e293b;">Пока нет распознанного текста.</div>
                <div id="voiceComparisonBox" style="display:none;padding:8px 10px;border-radius:7px;font-size:13px;font-weight:600;margin:6px 0;"></div>
                <div id="voiceTranslationWrap" style="display:none;margin:8px 0;"><span class="small">Перевод цели</span><div id="voiceTranslation" style="font-weight:600;color:#059669;"></div></div>
                <div id="voiceRecordingPlayback" style="display:none;margin-top:10px;">
                    <strong>Твоя запись</strong>
                    <audio id="voiceRecordedAudio" controls playsinline style="width:100%;margin-top:6px;"></audio>
                </div>
                <div id="voiceSupportNote" class="small" style="margin-top:8px;"></div>
            </div>

            <div style="display:flex;gap:8px;margin-top:15px;flex-wrap:wrap;">
                <button type="button" class="btn" style="background:#fee2e2;color:#991b1b;flex:1;" onclick="recordVoiceStep(false)">↻ Повторить попытку</button>
                <button type="button" class="btn" style="background:#d1fae5;color:#065f46;flex:1;" onclick="recordVoiceStep(true)">✓ Засчитать и дальше</button>
            </div>
        </div>
    `;
    document.getElementById('voiceTargetDisplay').textContent = voiceTargetText;
    document.getElementById('voiceSupportNote').textContent = voiceRecognitionSupported
        ? 'Распознавание речи: English (United Kingdom) + автостоп после паузы.'
        : 'В этом браузере нет встроенного распознавания речи. Запись и прослушивание твоего голоса всё равно доступны.';
    if (voiceTargetTranslation) {
        document.getElementById('voiceTranslationWrap').style.display = 'block';
        document.getElementById('voiceTranslation').textContent = voiceTargetTranslation;
    }
    setTimeout(() => speak(voiceTargetText), 300);
}

function updateVoiceComparisonUI() {
    const box = document.getElementById('voiceComparisonBox');
    if (!box) return;
    const cmp = evaluatePronunciationMatch(voiceTranscript, voiceTargetText, voiceTargetTranslation);
    box.style.display = 'block';
    box.textContent = cmp.label;
    if (cmp.status === 'ok') {
        box.style.background = '#d1fae5'; box.style.color = '#065f46';
    } else if (cmp.status === 'ru') {
        box.style.background = '#e0f2fe'; box.style.color = '#0369a1';
    } else {
        box.style.background = '#fef3c7'; box.style.color = '#92400e';
    }
}

function scheduleVoiceSilenceAutoStop() {
    if (voiceSilenceTimer) clearTimeout(voiceSilenceTimer);
    voiceSilenceTimer = setTimeout(() => {
        if (voiceMediaRecorder && voiceMediaRecorder.state === 'recording') {
            stopRecordingNow('⏹ Запись автоматически завершена после паузы.');
        }
    }, 1600);
}

function stopRecordingNow(statusMsgText = '⏳ Обрабатываем запись…') {
    if (voiceSilenceTimer) { clearTimeout(voiceSilenceTimer); voiceSilenceTimer = null; }
    const btn = document.getElementById('btnRecToggle');
    const status = document.getElementById('micStatus');
    if (voiceMediaRecorder && voiceMediaRecorder.state === 'recording') {
        voiceMediaRecorder.stop();
    }
    stopVoiceRecognition();
    if (micAudioStream) {
        micAudioStream.getTracks().forEach(track => track.stop());
        micAudioStream = null;
    }
    if (btn) { btn.textContent = '🎙️ Записать ещё раз'; btn.style.background = '#ef4444'; }
    if (status) status.textContent = statusMsgText;
    updateVoiceComparisonUI();
}

function setVoicePracticePhrase() {
    const input = document.getElementById('voicePhraseInput');
    if (!input) return;
    const phrase = input.value.trim();
    if (!phrase) {
        const item = activeGame.words[activeGame.currentIndex];
        voiceTargetText = item.en || '';
        voiceTargetTranslation = getVoiceTranslation(voiceTargetText, item);
    } else {
        voiceTargetText = phrase;
        voiceTargetTranslation = getVoiceTranslation(phrase, activeGame.words[activeGame.currentIndex]);
    }
    document.getElementById('voiceTargetDisplay').textContent = voiceTargetText;
    const wrap = document.getElementById('voiceTranslationWrap');
    if (voiceTargetTranslation) {
        wrap.style.display = 'block';
        document.getElementById('voiceTranslation').textContent = voiceTargetTranslation;
    } else {
        wrap.style.display = 'none';
        document.getElementById('voiceTranslation').textContent = '';
    }
    document.getElementById('voiceTranscript').textContent = 'Готово. Теперь произнеси эту фразу.';
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    speak(voiceTargetText);
}

function stopVoiceRecognition() {
    if (voiceSilenceTimer) { clearTimeout(voiceSilenceTimer); voiceSilenceTimer = null; }
    if (voiceRecognition) {
        try { voiceRecognition.onresult = null; voiceRecognition.onerror = null; voiceRecognition.onend = null; voiceRecognition.stop(); } catch (e) {}
        voiceRecognition = null;
    }
}

function cleanupVoiceCapture() {
    stopVoiceRecognition();
    if (voiceMediaRecorder && voiceMediaRecorder.state !== 'inactive') {
        try { voiceMediaRecorder.onstop = null; voiceMediaRecorder.stop(); } catch (e) {}
    }
    voiceMediaRecorder = null;
    if (micAudioStream) {
        micAudioStream.getTracks().forEach(track => track.stop());
        micAudioStream = null;
    }
    if (voiceAudioUrl) {
        URL.revokeObjectURL(voiceAudioUrl);
        voiceAudioUrl = null;
    }
    voiceAudioChunks = [];
}

async function toggleMicRecording() {
    const btn = document.getElementById('btnRecToggle');
    const status = document.getElementById('micStatus');
    if (voiceMediaRecorder && voiceMediaRecorder.state === 'recording') {
        stopRecordingNow();
        return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
        if (status) status.textContent = 'Запись недоступна. Открой сайт через HTTPS или localhost и используй современный браузер.';
        return;
    }

    cleanupVoiceCapture();
    voiceTranscript = '';
    const transcriptBox = document.getElementById('voiceTranscript');
    if (transcriptBox) transcriptBox.textContent = 'Слушаем…';
    const cmpBox = document.getElementById('voiceComparisonBox');
    if (cmpBox) cmpBox.style.display = 'none';
    const playback = document.getElementById('voiceRecordingPlayback');
    if (playback) playback.style.display = 'none';
    try {
        micAudioStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        voiceAudioChunks = [];
        let mimeType = '';
        if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) mimeType = 'audio/webm;codecs=opus';
        else if (MediaRecorder.isTypeSupported('audio/mp4')) mimeType = 'audio/mp4';
        voiceMediaRecorder = new MediaRecorder(micAudioStream, mimeType ? { mimeType } : undefined);
        voiceMediaRecorder.ondataavailable = event => { if (event.data && event.data.size) voiceAudioChunks.push(event.data); };
        voiceMediaRecorder.onstop = () => {
            const blob = new Blob(voiceAudioChunks, { type: voiceMediaRecorder?.mimeType || 'audio/webm' });
            if (blob.size) {
                if (voiceAudioUrl) URL.revokeObjectURL(voiceAudioUrl);
                voiceAudioUrl = URL.createObjectURL(blob);
                const audio = document.getElementById('voiceRecordedAudio');
                if (audio) { audio.src = voiceAudioUrl; document.getElementById('voiceRecordingPlayback').style.display = 'block'; }
            }
            if (status) status.textContent = voiceTranscript ? '✅ Запись завершена. Ниже сверка и твоя запись.' : '✅ Запись завершена. Компьютер не распознал речь — попробуй ещё раз чуть медленнее.';
            updateVoiceComparisonUI();
        };
        voiceMediaRecorder.start();
        if (btn) { btn.textContent = '⏹ Остановить запись'; btn.style.background = '#b91c1c'; }
        if (status) status.textContent = '🔴 Запись идёт. Произнеси слово — после паузы запись остановится сама.';

        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (Recognition) {
            voiceRecognition = new Recognition();
            voiceRecognition.lang = 'en-GB';
            voiceRecognition.continuous = true;
            voiceRecognition.interimResults = true;
            voiceRecognition.maxAlternatives = 1;
            voiceRecognition.onresult = event => {
                let finalText = '', interimText = '';
                let hasFinal = false;
                for (let i = 0; i < event.results.length; i++) {
                    const part = event.results[i][0]?.transcript || '';
                    if (event.results[i].isFinal) {
                        finalText += part + ' ';
                        hasFinal = true;
                    } else {
                        interimText += part;
                    }
                }
                voiceTranscript = (finalText + interimText).trim();
                const box = document.getElementById('voiceTranscript');
                if (box) box.textContent = voiceTranscript || 'Слушаем…';
                if (voiceTranscript) {
                    updateVoiceComparisonUI();
                    if (hasFinal) scheduleVoiceSilenceAutoStop();
                }
            };
            voiceRecognition.onerror = event => {
                if (status && event.error !== 'no-speech') status.textContent = 'Распознавание: ' + event.error + '. Аудиозапись продолжается.';
            };
            voiceRecognition.onend = () => {
                if (voiceMediaRecorder && voiceMediaRecorder.state === 'recording') {
                    stopRecordingNow('⏹ Запись завершена.');
                }
            };
            try { voiceRecognition.start(); } catch (e) {}
        }
    } catch (err) {
        cleanupVoiceCapture();
        if (status) status.textContent = 'Не удалось получить доступ к микрофону. Проверь разрешение браузера и подключение по HTTPS.';
        console.error('Voice recording error:', err);
    }
}

function recordVoiceStep(passed) {
    if (isStepLocked) return;
    isStepLocked = true;
    const wasRecording = voiceMediaRecorder && voiceMediaRecorder.state === 'recording';
    if (wasRecording) {
        voiceMediaRecorder.onstop = null;
        try { voiceMediaRecorder.stop(); } catch (e) {}
    }
    stopVoiceRecognition();
    if (micAudioStream) { micAudioStream.getTracks().forEach(track => track.stop()); micAudioStream = null; }
    voiceMediaRecorder = null;
    const item = activeGame.words[activeGame.currentIndex];
    recordUserAnswer(item.id, voiceTranscript || (passed ? 'Засчитано' : 'Попытка без распознавания'));
    if (passed) activeGame.correctWords.push(item);
    else activeGame.errors.push(item);
    if (voiceAudioUrl) { URL.revokeObjectURL(voiceAudioUrl); voiceAudioUrl = null; }
    activeGame.currentIndex++;
    renderGameStep();
}

// 8. Тест: Выбор 1 из 4
function renderTestChoiceMode() {
    const container = document.getElementById('activeGameContainer');
    const item = activeGame.words[activeGame.currentIndex];
    const correctTr = item.mainRu || item.ru || '';

    let distractors = dictionary.filter(w => w.id !== item.id && (w.mainRu || w.ru)).sort(() => Math.random() - 0.5).slice(0, 3);
    let options = [correctTr, ...distractors.map(d => d.mainRu || d.ru)].sort(() => Math.random() - 0.5);

    container.innerHTML = `
        <div class="card" style="text-align: center; max-width: 450px; margin: 0 auto; padding: 20px;">
            <div style="font-size: 13px; color: #64748b; margin-bottom: 5px;">🧠 Тест: выберите верный перевод</div>
            ${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb-large" style="margin:8px auto 0;">` : ''}
            <div style="font-size: 26px; font-weight: bold; color: #2c3e50; margin: 15px 0;">
                ${item.en} <button class="btn-audio" onclick="speak('${item.en}')">🔊</button>
            </div>
            <div style="display: flex; flex-direction: column; gap: 8px; margin-bottom: 15px;">
                ${options.map(opt => `<button type="button" class="test-option-btn" onclick="checkTestChoiceAnswer('${opt.replace(/'/g, "\\'")}', '${correctTr.replace(/'/g, "\\'")}')">${opt}</button>`).join('')}
            </div>
            <div id="testFeedback" style="display:none; padding:8px; border-radius:6px; font-weight:bold;"></div>
        </div>
    `;
}

function checkTestChoiceAnswer(selected, correct) {
    if (isStepLocked || !selected || !selected.trim()) return;
    isStepLocked = true;
    document.querySelectorAll('.test-option-btn').forEach(b => b.disabled = true);

    const item = activeGame.words[activeGame.currentIndex];
    recordUserAnswer(item.id, selected);
    const fb = document.getElementById('testFeedback');
    if (!fb) return;

    if (selected === correct) {
        fb.style.background = '#d1fae5'; fb.style.color = '#065f46'; fb.innerText = '✨ Верно!';
        activeGame.correctWords.push(item);
    } else {
        fb.style.background = '#fee2e2'; fb.style.color = '#991b1b'; fb.innerText = `❌ Ошибка! Правильно: "${correct}"`;
        activeGame.errors.push(item);
    }
    fb.style.display = 'block';

    gameAdvanceTimeoutId = setTimeout(() => { activeGame.currentIndex++; renderGameStep(); }, 1200);
}

// 9. Тест: Заполнение пропусков
function renderTestFillMode() {
    const container = document.getElementById('activeGameContainer');
    const item = activeGame.words[activeGame.currentIndex];
    const correctEn = item.en.toLowerCase();

    let maskedSentence = '';
    if (item.context && item.context.toLowerCase().includes(correctEn)) {
        let rawCtx = item.context.replace(/^\d+\.\s*/, '').split('—')[0].trim();
        maskedSentence = rawCtx.replace(new RegExp(correctEn, 'gi'), '_____');
    } else {
        maskedSentence = `Could you please tell me how to _____ this correctly?`;
    }

    let distractors = dictionary.filter(w => w.id !== item.id && w.en && w.en.length > 2).sort(() => Math.random() - 0.5).slice(0, 3);
    let options = [item.en, ...distractors.map(d => d.en)].sort(() => Math.random() - 0.5);

    container.innerHTML = `
        <div class="card" style="text-align: center; max-width: 480px; margin: 0 auto; padding: 20px;">
            <div style="font-size: 13px; color: #64748b; margin-bottom: 5px;">📝 Тест: вставьте пропущенное слово</div>
            ${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb-large" style="margin:8px auto 0;">` : ''}
            <div style="font-size: 17px; font-weight: bold; color: #1e293b; margin: 15px 0; background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #cbd5e1;">
                "${maskedSentence}"
            </div>
            <div style="font-size: 13px; color: #10b981; margin-bottom: 12px;">Подсказка (перевод): <strong>${item.mainRu || item.ru}</strong></div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 15px;">
                ${options.map(opt => `<button type="button" class="test-option-btn" onclick="checkTestFillAnswer('${opt.replace(/'/g, "\\'")}', '${item.en.replace(/'/g, "\\'")}')">${opt}</button>`).join('')}
            </div>
            <div id="testFillFeedback" style="display:none; padding:8px; border-radius:6px; font-weight:bold;"></div>
        </div>
    `;
}

function checkTestFillAnswer(selected, correct) {
    if (isStepLocked || !selected || !selected.trim()) return;
    isStepLocked = true;
    document.querySelectorAll('.test-option-btn').forEach(b => b.disabled = true);

    const item = activeGame.words[activeGame.currentIndex];
    recordUserAnswer(item.id, selected);
    const fb = document.getElementById('testFillFeedback');
    if (!fb) return;

    if (selected.toLowerCase() === correct.toLowerCase()) {
        fb.style.background = '#d1fae5'; fb.style.color = '#065f46'; fb.innerText = '✨ Отлично!';
        activeGame.correctWords.push(item);
    } else {
        fb.style.background = '#fee2e2'; fb.style.color = '#991b1b'; fb.innerText = `❌ Правильно: "${correct}"`;
        activeGame.errors.push(item);
    }
    fb.style.display = 'block';

    gameAdvanceTimeoutId = setTimeout(() => { activeGame.currentIndex++; renderGameStep(); }, 1200);
}

// 10. SRS Интервальное повторение
function renderSrsMode() { renderWrittenMode(); }

// 11. Конструктор слов
let scrambledUserLetters = [];
function renderScrambleMode() {
    const container = document.getElementById('activeGameContainer');
    const item = activeGame.words[activeGame.currentIndex];
    const letters = item.en.toLowerCase().split('').sort(() => Math.random() - 0.5);
    scrambledUserLetters = [];

    container.innerHTML = `
        <div class="card" style="text-align: center; max-width: 450px; margin: 0 auto; padding: 20px;">
            <div style="font-size: 13px; color: #64748b;">🔤 Конструктор слов: соберите слово по буквам</div>
            ${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb-large" style="margin:8px auto 0;">` : ''}
            <div style="font-size: 20px; font-weight: bold; color: #27ae60; margin: 10px 0;">${item.mainRu || item.ru}</div>
            
            <div id="scrambleAnswerBox" style="min-height: 40px; border-bottom: 2px solid #0284c7; font-size: 24px; font-weight: bold; letter-spacing: 4px; color: #1e293b; margin-bottom: 15px; display: flex; justify-content: center; gap: 4px;"></div>
            
            <div id="scrambleLettersBox" style="display: flex; justify-content: center; flex-wrap: wrap; gap: 6px; margin-bottom: 15px;">
                ${letters.map((char) => `<button type="button" class="btn-sm" style="font-size:16px; padding:6px 12px;" onclick="addScrambleLetter('${char}', this)">${char}</button>`).join('')}
            </div>

            <div style="display: flex; gap: 8px;">
                <button type="button" class="btn-main" style="background:#64748b;" onclick="resetScramble()">🔄 Сброс</button>
                <button type="button" class="btn-main" id="btnCheckScramble" onclick="checkScrambleAnswer('${item.en.replace(/'/g, "\\'")}')">Проверить</button>
            </div>
            <div id="scrambleFeedback" style="display:none; margin-top:12px; padding:8px; border-radius:6px; font-weight:bold;"></div>
        </div>
    `;
}

function addScrambleLetter(char, btn) {
    if (isStepLocked) return;
    scrambledUserLetters.push(char);
    btn.disabled = true;
    document.getElementById('scrambleAnswerBox').innerText = scrambledUserLetters.join('').toUpperCase();
}

function resetScramble() {
    if (isStepLocked) return;
    scrambledUserLetters = [];
    document.getElementById('scrambleAnswerBox').innerText = '';
    document.querySelectorAll('#scrambleLettersBox button').forEach(b => b.disabled = false);
}

function checkScrambleAnswer(correct) {
    if (isStepLocked) return;
    const fb = document.getElementById('scrambleFeedback');
    const userStr = scrambledUserLetters.join('').trim();
    if (!userStr) {
        if (fb) {
            fb.style.background = '#fef3c7'; fb.style.color = '#92400e';
            fb.innerText = '⚠️ Выберите буквы — пустой ответ не принимается!';
            fb.style.display = 'block';
        }
        return;
    }

    isStepLocked = true;
    const btn = document.getElementById('btnCheckScramble');
    if (btn) btn.disabled = true;

    const item = activeGame.words[activeGame.currentIndex];
    recordUserAnswer(item.id, userStr);

    if (userStr.toLowerCase() === correct.toLowerCase()) {
        fb.style.background = '#d1fae5'; fb.style.color = '#065f46'; fb.innerText = '✨ Верно!';
        activeGame.correctWords.push(item);
    } else {
        fb.style.background = '#fee2e2'; fb.style.color = '#991b1b'; fb.innerText = `❌ Слово: "${correct}"`;
        activeGame.errors.push(item);
    }
    fb.style.display = 'block';
    gameAdvanceTimeoutId = setTimeout(() => { activeGame.currentIndex++; renderGameStep(); }, 1200);
}

// 12. Словарный спринт
function renderSprintMode() {
    const container = document.getElementById('activeGameContainer');
    if (!activeGame.sprintTimer) {
        activeGame.sprintTimer = setInterval(() => {
            activeGame.timeLeft--;
            const timerEl = document.getElementById('sprintTimeLabel');
            if (timerEl) timerEl.innerText = activeGame.timeLeft;
            updateLessonLiveStats();
            if (activeGame.timeLeft <= 0) {
                clearInterval(activeGame.sprintTimer);
                activeGame.sprintTimer = null;
                showGameSummary();
            }
        }, 1000);
    }

    const item = activeGame.words[activeGame.currentIndex % activeGame.words.length];
    const isCorrectPair = Math.random() > 0.5;
    let shownTranslation = isCorrectPair ? (item.mainRu || item.ru) : (dictionary[Math.floor(Math.random() * dictionary.length)].mainRu || 'дерево');

    container.innerHTML = `
        <div class="card" style="text-align: center; max-width: 450px; margin: 0 auto; padding: 20px;">
            <div style="display: flex; justify-content: space-between; font-size: 14px; font-weight: bold; color: #64748b; margin-bottom: 10px;">
                <span>⏱️ Время: <strong id="sprintTimeLabel" style="color:#ef4444;">${activeGame.timeLeft}</strong> с</span>
                <span>⭐ Очки: <strong style="color:#10b981;">${activeGame.score}</strong></span>
            </div>
            
            <div style="font-size: 28px; font-weight: bold; color: #1e293b; margin: 10px 0;">${item.en}</div>
            <div style="font-size: 20px; font-weight: 600; color: #0284c7; margin-bottom: 20px;">= ${shownTranslation}?</div>

            <div style="display: flex; gap: 10px;">
                <button type="button" class="btn-main" style="background:#ef4444;" onclick="answerSprint(${!isCorrectPair}, '${shownTranslation.replace(/'/g, "\\'")}')">❌ Неверно</button>
                <button type="button" class="btn-main" style="background:#10b981;" onclick="answerSprint(${isCorrectPair}, '${shownTranslation.replace(/'/g, "\\'")}')">✅ Верно</button>
            </div>
        </div>
    `;
}

function answerSprint(isRight, shownTr) {
    if (isStepLocked) return;
    isStepLocked = true;
    const item = activeGame.words[activeGame.currentIndex % activeGame.words.length];
    recordUserAnswer(item.id, `${isRight ? 'Верно' : 'Неверно'} («${shownTr}»)`);
    if (isRight) {
        activeGame.score += 10;
        activeGame.correctWords.push(item);
    } else {
        activeGame.errors.push(item);
    }
    activeGame.currentIndex++;
    renderGameStep();
}

// ==========================================
// 9. ИТОГОВЫЙ ЭКРАН (С «ВАШ ОТВЕТ»)
// ==========================================
function showGameSummary() {
    clearGameTimers();
    const container = document.getElementById('activeGameContainer');
    if (!container) return;

    const totalSelected = activeGame.words.length;
    const passedCount = activeGame.currentIndex;
    const correctCount = activeGame.correctWords.length;
    const errorsCount = activeGame.errors.length;
    const repeatCount = activeGame.repeatWords ? activeGame.repeatWords.length : 0;
    const untouchedWords = activeGame.words.slice(activeGame.currentIndex);

    let tagOptionsHtml = '';
    categories.forEach(c => c.tags.forEach(t => tagOptionsHtml += `<option value="${t}">#${t}</option>`));

    let html = `
        <div class="card" style="padding: 20px;">
            <h2 style="text-align: center; color: #2c3e50; margin-bottom: 6px;">📊 Итоги тренировки</h2>
            <div style="text-align: center; font-size: 13px; color: #475569; margin-bottom: 15px; background: #f8fafc; padding: 10px; border-radius: 8px;">
                Всего в сессии: <strong>${totalSelected}</strong> | Пройдено: <strong>${passedCount}</strong> | 
                Верно: <strong style="color:#10b981;">${correctCount}</strong> | 
                Ошибок: <strong style="color:#ef4444;">${errorsCount}</strong> 
                ${repeatCount > 0 ? `| Повторить: <strong style="color:#f59e0b;">${repeatCount}</strong>` : ''}
                | Не участвовало: <strong style="color:#64748b;">${untouchedWords.length}</strong>
            </div>
            
            <div class="bulk-panel" style="margin-bottom: 15px; border-radius: 8px;">
                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                    <strong>Массовое изменение тегов (<span id="gameSelectedCount">0</span> слов):</strong>
                    <select id="gameBulkTagSelect" style="padding: 4px; border-radius: 4px; font-size: 12px;">
                        <option value="">-- Выберите тег --</option>
                        ${tagOptionsHtml}
                    </select>
                    <button class="btn-action" style="background:#2ecc71;" onclick="applyGameBulkTag('add')">+ Тег</button>
                    <button class="btn-action" style="background:#e67e22;" onclick="applyGameBulkTag('remove')">- Тег</button>
                </div>
            </div>
            
            <div style="display: flex; flex-direction: column; gap: 8px;">
    `;

    if (activeGame.errors.length > 0) {
        html += `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
                <span style="font-weight:bold; font-size:13px; color:#ef4444;">❌ Ошибки (${activeGame.errors.length}):</span>
                <button type="button" class="btn-sm" onclick="toggleBlockSelection('group_errors')">☑ Выбрать весь блок</button>
            </div>
        `;
        activeGame.errors.forEach(item => html += generateSummaryWordRow(item, '#fee2e2', '#fca5a5', '❌', 'group_errors'));
    }

    if (activeGame.repeatWords && activeGame.repeatWords.length > 0) {
        html += `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
                <span style="font-weight:bold; font-size:13px; color:#f59e0b;">🔄 Нужно повторить (${activeGame.repeatWords.length}):</span>
                <button type="button" class="btn-sm" onclick="toggleBlockSelection('group_repeat')">☑ Выбрать весь блок</button>
            </div>
        `;
        activeGame.repeatWords.forEach(item => html += generateSummaryWordRow(item, '#fef3c7', '#fcd34d', '🔄', 'group_repeat'));
    }

    if (activeGame.correctWords.length > 0) {
        html += `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
                <span style="font-weight:bold; font-size:13px; color:#10b981;">✅ Правильные (${activeGame.correctWords.length}):</span>
                <button type="button" class="btn-sm" onclick="toggleBlockSelection('group_correct')">☑ Выбрать весь блок</button>
            </div>
        `;
        activeGame.correctWords.forEach(item => html += generateSummaryWordRow(item, '#d1fae5', '#6ee7b7', '✅', 'group_correct'));
    }

    if (untouchedWords.length > 0) {
        html += `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px;">
                <span style="font-weight:bold; font-size:13px; color:#64748b;">⏳ Не участвовали в уроке (${untouchedWords.length}):</span>
                <button type="button" class="btn-sm" onclick="toggleBlockSelection('group_untouched')">☑ Выбрать весь блок</button>
            </div>
        `;
        untouchedWords.forEach(item => html += generateSummaryWordRow(item, '#f1f5f9', '#cbd5e1', '⏳', 'group_untouched'));
    }

    html += `
            </div>
            <button class="btn-main" style="margin-top: 20px;" onclick="exitGame()">К настройкам</button>
        </div>
    `;
    container.innerHTML = html;
}

function generateSummaryWordRow(item, bg, border, icon, groupClass) {
    const tagsStr = item.tags ? item.tags.map(t => `#${t}`).join(' ') : '';
    const isChecked = gameSelectedWordIds.map(String).includes(String(item.id));
    const userAns = activeGame.userAnswers && activeGame.userAnswers[item.id];
    const userAnsHtml = userAns
        ? `<div style="font-size:12px; color:#1e293b; margin-top:3px;"><strong>Ваш ответ:</strong> <span>${userAns}</span></div>`
        : `<div style="font-size:12px; color:#64748b; margin-top:3px;"><strong>Ваш ответ:</strong> <span>—</span></div>`;

    return `
        <div style="display: flex; align-items: center; gap: 10px; background: ${bg}; border: 1px solid ${border}; padding: 8px 12px; border-radius: 6px;">
            <input type="checkbox" class="word-checkbox ${groupClass}" value="${item.id}" ${isChecked ? 'checked' : ''} onchange="toggleGameSelectWord(${item.id})">
            ${item.image ? `<img src="${item.image}" alt="${item.en}" class="word-thumb">` : ''}
            <div style="flex: 1;">
                <strong>${item.en}</strong> — ${item.mainRu || item.ru} 
                <span style="font-size: 11px; color: #64748b; margin-left: 6px;">(${tagsStr})</span>
                ${userAnsHtml}
            </div>
            <button type="button" class="btn-action" style="background:#0284c7;" onclick="openQuickTagModal(${item.id})">✏ теги</button>
            <span>${icon}</span>
        </div>
    `;
}

function toggleBlockSelection(groupClass) {
    const checkboxes = document.querySelectorAll(`.${groupClass}`);
    let allChecked = true;
    checkboxes.forEach(cb => { if (!cb.checked) allChecked = false; });

    checkboxes.forEach(cb => {
        cb.checked = !allChecked;
        const idStr = String(cb.value);
        if (!allChecked) {
            if (!gameSelectedWordIds.map(String).includes(idStr)) gameSelectedWordIds.push(idStr);
        } else {
            gameSelectedWordIds = gameSelectedWordIds.filter(i => String(i) !== idStr);
        }
    });

    const label = document.getElementById('gameSelectedCount');
    if (label) label.innerText = gameSelectedWordIds.length;
}

function toggleGameSelectWord(id) {
    const idStr = String(id);
    if (gameSelectedWordIds.map(String).includes(idStr)) {
        gameSelectedWordIds = gameSelectedWordIds.filter(i => String(i) !== idStr);
    } else {
        gameSelectedWordIds.push(idStr);
    }
    const label = document.getElementById('gameSelectedCount');
    if (label) label.innerText = gameSelectedWordIds.length;
}

function applyGameBulkTag(action) {
    const sel = document.getElementById('gameBulkTagSelect');
    if (!sel || !sel.value) { alert('Выберите тег!'); return; }
    if (gameSelectedWordIds.length === 0) { alert('Отметьте галочками хотя бы одно слово!'); return; }

    const tag = sel.value;
    const selectedSet = new Set(gameSelectedWordIds.map(String));
    dictionary = dictionary.map(item => {
        if (selectedSet.has(String(item.id))) {
            let tags = item.tags ? [...item.tags] : [];
            if (action === 'add' && !tags.includes(tag)) tags.push(tag);
            if (action === 'remove') tags = tags.filter(t => t !== tag);
            return { ...item, tags };
        }
        return item;
    });

    saveAndRender(); showGameSummary();
    alert('Теги обновлены!');
}

async function hashPassword(p) {
    const msg = new TextEncoder().encode(p);
    const hash = await crypto.subtle.digest('SHA-256', msg);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function openChangePasswordModal() { document.getElementById('changePasswordModal').style.display = 'flex'; }
function closeChangePasswordModal() { document.getElementById('changePasswordModal').style.display = 'none'; }
async function submitChangePassword() {
    const oldP = document.getElementById('oldPasswordInput').value;
    const newP = document.getElementById('newPasswordInput').value;
    if (!oldP || !newP) return;
    const hash = await hashPassword(newP);
    await db.ref(`users_db/${currentUser}`).update({ password: hash });
    alert('Пароль изменен!');
    closeChangePasswordModal();
}

updateColumnCheckboxes();
