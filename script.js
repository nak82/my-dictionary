// ==========================================
// 8. ТРЕНАЖЕР И ИГРЫ (БЕЗ ПУСТЫХ ОТВЕТОВ, ЗАЩИТА ОТ ДВОЙНОГО КЛИКА, СТАТИСТИКА И ИТОГИ)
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

function startGame(mode) {
    if (trainerSelectedIds.length === 0) {
        alert('Отметьте хотя бы одно слово для тренировки!');
        return;
    }

    clearGameTimers();
    isStepLocked = false;
    gameSelectedWordIds = [];

    const selectedWords = trainerPoolWords.filter(w => trainerSelectedIds.includes(w.id));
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