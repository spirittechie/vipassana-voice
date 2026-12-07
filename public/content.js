/* global chrome */
const SVG_MIC_HTML = `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-6 h-6">
      <path stroke-linecap="round" stroke-linejoin="round" d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z" />
    </svg>`;
const SVG_MIC_SPINNING_HTML = `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-6 h-6">
        <style>
        .spinnerMic { transform-origin: center; animation: spinner_svv2 0.75s infinite linear; }
        @keyframes spinner_svv2 { 100% { transform: rotate(360deg); } }
        </style>
        <path class="spinnerMic" stroke-linecap="round" stroke-linejoin="round" d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z" />
    </svg>`;
const SVG_SPINNER_HTML =
    '<svg viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-6 h-6"> <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none" stroke-dasharray="15 85" transform="rotate(0)"> <animateTransform attributeName="transform" attributeType="XML" type="rotate" from="0 12 12" to="360 12 12" dur="0.75s" repeatCount="indefinite"/> </circle> </svg>';

const VIPASSANA_VOICE_TRANSCRIBE_MESSAGE = 'vipassana_voice_transcribe_audio';
const MICROPHONE_MUTE_GRACE_MS = 3000;
const SUPPORTED_AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4'];
const MIN_RECORDING_BYTES = 64;
const AUDIO_VALIDATION_TIMEOUT_MS = 3000;
const EXTENSION_RELOAD_MESSAGE = 'Vipassana Voice was reloaded. Refresh this page before recording again.';
const PRO_MAIN_MICROPHONE_BUTTON_CLASSES =
    'flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:opacity-70 focus-visible:outline-none focus-visible:outline-black disabled:text-[#f4f4f4] disabled:hover:opacity-100 dark:focus-visible:outline-white disabled:dark:bg-token-text-quaternary dark:disabled:text-token-main-surface-secondary bg-black text-white dark:bg-white dark:text-black disabled:bg-[#D7D7D7]';
const NON_PRO_MAIN_MICROPHONE_BUTTON_CLASSES =
    'flex h-9 w-9 items-center justify-center rounded-full bg-black text-white transition-colors hover:opacity-70 focus-visible:outline-none focus-visible:outline-black disabled:bg-[#D7D7D7] disabled:text-[#f4f4f4] disabled:hover:opacity-100 dark:bg-white dark:text-black dark:focus-visible:outline-white disabled:dark:bg-token-text-quaternary dark:disabled:text-token-main-surface-secondary';
const SECONDARY_MICROPHONE_BUTTON_CLASSES =
    'flex h-9 w-9 items-center justify-center rounded-full bg-black text-white transition-colors hover:opacity-70 focus-visible:outline-none focus-visible:outline-black disabled:bg-[#D7D7D7] disabled:text-[#f4f4f4] disabled:hover:opacity-100 dark:bg-white dark:text-black dark:focus-visible:outline-white disabled:dark:bg-token-text-quaternary dark:disabled:text-token-main-surface-secondary';

const PRIMARY_EDITOR_SELECTOR = '[role="textbox"][contenteditable="true"]';
const LEGACY_EDITOR_SELECTOR =
    '#prompt-textarea, [data-testid="prompt-textarea"][contenteditable], textarea[data-testid="prompt-textarea"]';
const EDITOR_SELECTOR = `${PRIMARY_EDITOR_SELECTOR}, ${LEGACY_EDITOR_SELECTOR}`;
const CHATGPT_COMPOSER_SELECTOR = 'form[data-type="unified-composer"], [data-type="unified-composer"], [data-testid="composer"]';
const COMPOSER_CONTROL_SELECTOR =
    '[data-testid="composer-speech-button-container"], [data-testid="composer-trailing-actions"], #composer-submit-button, button[data-testid="send-button"], button[aria-label="Dictate"], button[aria-label="Start dictation"], button[aria-label="Dictate button"], button[aria-label="Start Voice"]';
const PARENT_CONTAINER_SELECTOR = '.grid.grid-cols-\\[auto_1fr_auto\\]';
const BUTTONS_AREA_SELECTOR = '.\\[grid-area\\:trailing\\] .ms-auto.flex.items-center';
const GENERIC_EDITOR_SELECTOR = 'textarea, input, [contenteditable]:not([contenteditable="false"])';
const TERMINAL_INPUT_PROXY_SELECTOR = '.xterm-helper-textarea, textarea[aria-label="Terminal input"]';
const SUPPORTED_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel']);
const MIC_ROOT_ATTRIBUTE = 'data-vipassana-voice-root';
const MIC_ROOT_SELECTOR = `[${MIC_ROOT_ATTRIBUTE}]`;
const RUNTIME_STATE_ATTRIBUTE = 'data-vipassana-voice-runtime';
const CONTENT_REVISION = 'terminal-panel-anchor-v1';

const runtimeState = {
    version: chrome.runtime.getManifest().version,
    contentRevision: CONTENT_REVISION,
    contentScriptLoaded: true,
    initialized: false,
    editorFound: false,
    composerFound: false,
    actionAreaFound: false,
    controlCreated: false,
    controlConnected: false,
    controlVisible: false,
    survivesRerender: false,
    currentUrl: window.location.href,
};

const TESTING = false;

function logError(message, error) {
    console.error(`[Vipassana Voice] ${message}`, error);
}

class VipassanaVoiceError extends Error {
    constructor(code, stage, message, details = {}) {
        super(message);
        this.name = 'VipassanaVoiceError';
        this.code = code;
        this.stage = stage;
        this.details = details;
    }
}

function extensionApiFailure(error, operation) {
    if (error instanceof VipassanaVoiceError) return error;
    const runtimeMessage = typeof error?.message === 'string' ? error.message : '';
    const contextUnavailable =
        !globalThis.chrome?.runtime ||
        !globalThis.chrome?.storage?.sync ||
        /extension context invalidated|cannot read properties of undefined.*(?:sync|sendmessage)/i.test(runtimeMessage);
    return new VipassanaVoiceError(
        'WTC-MSG-001',
        contextUnavailable ? 'extension-context' : 'extension-api',
        contextUnavailable ? EXTENSION_RELOAD_MESSAGE : 'Vipassana Voice could not access the extension runtime.',
        {
            operation,
            errorName: error?.name || null,
            runtimeMessage: runtimeMessage || null,
        }
    );
}

function requireExtensionContext(operation) {
    if (!globalThis.chrome?.runtime || !globalThis.chrome?.storage?.sync) {
        throw extensionApiFailure(new Error('Extension context invalidated.'), operation);
    }
}

function getRuntimeLastError() {
    try {
        return globalThis.chrome?.runtime?.lastError || null;
    } catch (error) {
        return error;
    }
}

function createAttemptId() {
    if (globalThis.crypto?.randomUUID) {
        return globalThis.crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

function emitDiagnostic(level, attemptId, stage, code = null, details = {}) {
    const diagnostic = {
        type: 'vipassana-voice-diagnostic',
        timestamp: new Date().toISOString(),
        attemptId,
        stage,
        code,
        details,
    };
    console[level](diagnostic);
    document?.documentElement?.setAttribute('data-vipassana-voice-last-diagnostic', JSON.stringify(diagnostic));
}

function showStatus(message, kind = 'error') {
    let status = document.getElementById('vipassana-voice-status');
    if (!status) {
        status = document.createElement('div');
        status.id = 'vipassana-voice-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        document.body.appendChild(status);
    }
    status.dataset.kind = kind;
    status.textContent = message;
    status.hidden = false;
    window.clearTimeout(showStatus.timeoutId);
    showStatus.timeoutId = window.setTimeout(() => {
        status.hidden = true;
    }, kind === 'error' ? 9000 : 3500);
}

function toVipassanaError(error, fallbackCode = 'WTC-INT-001', fallbackStage = 'content') {
    if (error instanceof VipassanaVoiceError) return error;
    return new VipassanaVoiceError(error?.code || fallbackCode, error?.stage || fallbackStage, error?.message || 'Unexpected Vipassana Voice failure.', error?.details || {});
}

function updateRuntimeState(update = {}) {
    Object.assign(runtimeState, update);
    if (window.location?.href) {
        runtimeState.currentUrl = window.location.href;
    }
    document?.documentElement?.setAttribute(RUNTIME_STATE_ATTRIBUTE, JSON.stringify(runtimeState));
}

function isControlVisible(control) {
    if (!control?.isConnected || control.closest('[hidden], [aria-hidden="true"], [inert]')) {
        return false;
    }

    const rect = control.getBoundingClientRect();
    if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        rect.right <= 0 ||
        rect.bottom <= 0 ||
        rect.left >= window.innerWidth ||
        rect.top >= window.innerHeight
    ) {
        return false;
    }

    for (let element = control; element; element = element.parentElement) {
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0') {
            return false;
        }
    }

    if (typeof document.elementsFromPoint === 'function') {
        const centerX = Math.max(0, Math.min(window.innerWidth - 1, rect.left + rect.width / 2));
        const centerY = Math.max(0, Math.min(window.innerHeight - 1, rect.top + rect.height / 2));
        const hitStack = document.elementsFromPoint(centerX, centerY);
        if (hitStack.length > 0 && !hitStack.some((element) => element === control || control.contains(element))) {
            return false;
        }
    }

    return true;
}

updateRuntimeState();

function isElementVisible(element) {
    if (!element?.isConnected || element.closest('[hidden], [aria-hidden="true"], [inert]')) {
        return false;
    }

    for (let current = element; current; current = current.parentElement) {
        const style = window.getComputedStyle(current);
        if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            style.visibility === 'collapse' ||
            Number.parseFloat(style.opacity) === 0
        ) {
            return false;
        }
    }

    return element.getClientRects().length > 0;
}

function getEditorPositionAnchor(element) {
    if (!(element instanceof Element)) {
        return element;
    }

    if (element.matches(TERMINAL_INPUT_PROXY_SELECTOR) || element.closest('.xterm')) {
        return element.closest('.xterm') || element;
    }

    return element;
}

function isVisibleEditor(element) {
    const positionAnchor = getEditorPositionAnchor(element);
    if (!isElementVisible(positionAnchor)) {
        return false;
    }

    const rect = positionAnchor.getBoundingClientRect();
    return (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.right > 0 &&
        rect.bottom > 0 &&
        rect.left < window.innerWidth &&
        rect.top < window.innerHeight
    );
}

function isSensitiveField(element) {
    const autocomplete = (element.getAttribute('autocomplete') || '').toLowerCase();
    if (/^(?:current-password|new-password|one-time-code|cc-|transaction-)/.test(autocomplete)) {
        return true;
    }

    const identity = [element.id, element.getAttribute('name'), element.getAttribute('aria-label'), element.getAttribute('placeholder')]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    return /(?:password|passcode|one[-_ ]?time|\botp\b|credit[-_ ]?card|card[-_ ]?(?:number|cvc|cvv)|social[-_ ]?security|\bssn\b)/.test(identity);
}

function isContentEditableElement(element) {
    const contentEditable = element.getAttribute('contenteditable');
    return element.isContentEditable || contentEditable === '' || contentEditable === 'true' || contentEditable === 'plaintext-only';
}

function isEligibleEditor(element) {
    if (!(element instanceof Element) || element.closest(MIC_ROOT_SELECTOR)) {
        return false;
    }
    if (element.matches('[disabled], [readonly], [aria-disabled="true"], [aria-readonly="true"]') || isSensitiveField(element)) {
        return false;
    }
    if (element instanceof HTMLInputElement) {
        return SUPPORTED_INPUT_TYPES.has(element.type);
    }
    if (element instanceof HTMLTextAreaElement) {
        return true;
    }
    return isContentEditableElement(element);
}

function getEligibleEditorFromTarget(target) {
    if (!(target instanceof Element)) {
        return null;
    }
    const candidate = target.matches(GENERIC_EDITOR_SELECTOR) ? target : target.closest(GENERIC_EDITOR_SELECTOR);
    return candidate && isEligibleEditor(candidate) ? candidate : null;
}

function getEligibleEditorFromEvent(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
    for (const target of path) {
        const editor = getEligibleEditorFromTarget(target);
        if (editor) {
            return editor;
        }
    }
    return null;
}

function getDeepActiveEditor() {
    let activeElement = document.activeElement;
    while (activeElement?.shadowRoot?.activeElement) {
        activeElement = activeElement.shadowRoot.activeElement;
    }
    return getEligibleEditorFromTarget(activeElement);
}

function getChatGPTEditorFromTarget(target) {
    if (!(target instanceof Element)) {
        return null;
    }
    return target.matches(EDITOR_SELECTOR) ? target : target.closest(EDITOR_SELECTOR);
}

function isChatGPTPage() {
    return /^(?:chat\.openai\.com|(?:www\.)?chatgpt\.com)$/.test(window.location.hostname) || Boolean(document.querySelector(CHATGPT_COMPOSER_SELECTOR));
}

function getOrderedChatGPTEditors(preferredTarget = null) {
    const primaryEditors = Array.from(document.querySelectorAll(PRIMARY_EDITOR_SELECTOR)).filter(isVisibleEditor);
    const editors = primaryEditors.length
        ? primaryEditors
        : Array.from(document.querySelectorAll(LEGACY_EDITOR_SELECTOR)).filter(isVisibleEditor);
    const preferredEditor = getChatGPTEditorFromTarget(preferredTarget);
    const activeEditor = getChatGPTEditorFromTarget(document.activeElement);
    const previousEditor = getChatGPTEditorFromTarget(lastFocusedEditor);
    const currentMountedEditor = getChatGPTEditorFromTarget(mountedEditor);
    const orderedEditors = [
        preferredEditor,
        activeEditor,
        previousEditor,
        currentMountedEditor,
        ...editors.sort((left, right) => right.getBoundingClientRect().bottom - left.getBoundingClientRect().bottom),
    ];

    return orderedEditors.filter((editor, index) => editor && isVisibleEditor(editor) && orderedEditors.indexOf(editor) === index);
}

function findChatGPTEditor(preferredTarget = null) {
    return getOrderedChatGPTEditors(preferredTarget)[0] || null;
}

function findChatGPTComposer(editor) {
    if (!isVisibleEditor(editor)) {
        return null;
    }

    const form = editor.closest('form');
    if (form?.isConnected && isElementVisible(form)) {
        return form;
    }

    const semanticComposer = editor.closest(CHATGPT_COMPOSER_SELECTOR);
    return semanticComposer?.isConnected && isElementVisible(semanticComposer) ? semanticComposer : null;
}

function lowestCommonAncestor(firstElement, secondElement, boundary) {
    if (!firstElement || !secondElement || !boundary?.contains(firstElement) || !boundary.contains(secondElement)) {
        return null;
    }

    for (let ancestor = firstElement.parentElement; ancestor && ancestor !== boundary; ancestor = ancestor.parentElement) {
        if (ancestor.contains(secondElement)) {
            return ancestor;
        }
    }

    return null;
}

function directChildContaining(container, element) {
    let child = element;
    while (child?.parentElement && child.parentElement !== container) {
        child = child.parentElement;
    }
    return child?.parentElement === container ? child : null;
}

function findVisibleButton(composer, selector) {
    return Array.from(composer.querySelectorAll(selector)).find(isElementVisible) || null;
}

function findControlGroup(control, composer) {
    if (!control) {
        return null;
    }

    for (let ancestor = control.parentElement; ancestor && ancestor !== composer; ancestor = ancestor.parentElement) {
        const visibleButtons = Array.from(ancestor.querySelectorAll('button')).filter(isElementVisible);
        if (visibleButtons.length >= 2 && isElementVisible(ancestor)) {
            return ancestor;
        }
    }

    return null;
}

function findChatGPTActionArea(composer) {
    if (!composer?.isConnected || !isElementVisible(composer)) {
        return null;
    }

    const dictateButton = findVisibleButton(composer, 'button[aria-label="Dictate"]');
    const voiceButton = findVisibleButton(composer, 'button[aria-label="Start Voice"]');
    const nativeControlsGroup = lowestCommonAncestor(dictateButton, voiceButton, composer);

    if (nativeControlsGroup && isElementVisible(nativeControlsGroup)) {
        return {
            actions: nativeControlsGroup,
            before: directChildContaining(nativeControlsGroup, dictateButton),
            strategy: 'native-voice-controls',
        };
    }

    const trailingActions = composer.querySelector('[data-testid="composer-trailing-actions"]');
    if (trailingActions?.isConnected && isElementVisible(trailingActions)) {
        const firstNativeControl = Array.from(trailingActions.children).find((child) => !child.matches(MIC_ROOT_SELECTOR));
        return { actions: trailingActions, before: firstNativeControl || null, strategy: 'trailing-actions' };
    }

    const speechControl = findVisibleButton(
        composer,
        'button[aria-label="Dictate"], button[aria-label="Start dictation"], button[aria-label="Dictate button"], button[aria-label="Start Voice"]'
    );
    const speechGroup = findControlGroup(speechControl, composer);
    if (speechGroup) {
        return {
            actions: speechGroup,
            before: directChildContaining(speechGroup, speechControl),
            strategy: 'native-control-group',
        };
    }

    const submitButton = findVisibleButton(composer, '#composer-submit-button, button[data-testid="send-button"]');
    const submitGroup = findControlGroup(submitButton, composer) || submitButton?.parentElement;
    if (submitGroup?.isConnected && submitGroup !== composer && isElementVisible(submitGroup)) {
        return {
            actions: submitGroup,
            before: directChildContaining(submitGroup, submitButton),
            strategy: 'submit-control-group',
        };
    }

    const legacyComposer = composer.matches(PARENT_CONTAINER_SELECTOR) ? composer : composer.querySelector(PARENT_CONTAINER_SELECTOR);
    const legacyButtons = legacyComposer?.querySelector(BUTTONS_AREA_SELECTOR);
    if (legacyButtons?.isConnected && isElementVisible(legacyButtons)) {
        return { actions: legacyButtons, before: legacyButtons.firstElementChild, strategy: 'legacy-grid' };
    }

    return null;
}

function getChatGPTComposerContext(preferredTarget = null) {
    const primaryEditor = findChatGPTEditor(preferredTarget);
    const editors = [primaryEditor, ...getOrderedChatGPTEditors(preferredTarget)].filter(
        (editor, index, candidates) => editor && candidates.indexOf(editor) === index
    );
    let composerFound = false;

    for (const editor of editors) {
        const composer = findChatGPTComposer(editor);
        if (!composer) {
            continue;
        }
        composerFound = true;

        const actionArea = findChatGPTActionArea(composer);
        if (actionArea) {
            updateRuntimeState({ editorFound: true, composerFound: true, actionAreaFound: true });
            return { editor, composer, ...actionArea };
        }
    }

    updateRuntimeState({ editorFound: editors.length > 0, composerFound, actionAreaFound: false });
    return null;
}

async function retrieveFromStorage(key) {
    return new Promise((resolve, reject) => {
        try {
            requireExtensionContext('storage-read');
            chrome.storage.sync.get(key, function (result) {
                const runtimeError = getRuntimeLastError();
                if (runtimeError) {
                    reject(extensionApiFailure(runtimeError, 'storage-read'));
                    return;
                }
                resolve(result?.[key]);
            });
        } catch (error) {
            reject(extensionApiFailure(error, 'storage-read'));
        }
    });
}

async function storeInStorage(values) {
    return new Promise((resolve, reject) => {
        try {
            requireExtensionContext('storage-write');
            chrome.storage.sync.set(values, function () {
                const runtimeError = getRuntimeLastError();
                if (runtimeError) {
                    reject(extensionApiFailure(runtimeError, 'storage-write'));
                    return;
                }
                resolve();
            });
        } catch (error) {
            reject(extensionApiFailure(error, 'storage-write'));
        }
    });
}

async function readBlobAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new VipassanaVoiceError('WTC-AUD-004', 'audio-serialization', 'The recording could not be prepared for extension messaging.', { errorName: reader.error?.name || null }));
        reader.readAsDataURL(blob);
    });
}

async function validateRecordedAudio(audioBlob) {
    if (audioBlob.size < MIN_RECORDING_BYTES) {
        throw new VipassanaVoiceError('WTC-AUD-005', 'audio-validation', 'The recording is incomplete and cannot be transcribed.', {
            audioBytes: audioBlob.size,
        });
    }

    if (typeof window.Audio !== 'function' || typeof URL.createObjectURL !== 'function') {
        return;
    }

    const objectUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio();
    try {
        await new Promise((resolve, reject) => {
            const timeoutId = window.setTimeout(() => reject(new Error('Audio validation timed out.')), AUDIO_VALIDATION_TIMEOUT_MS);
            audio.addEventListener(
                'loadeddata',
                () => {
                    window.clearTimeout(timeoutId);
                    resolve();
                },
                { once: true }
            );
            audio.addEventListener(
                'error',
                () => {
                    window.clearTimeout(timeoutId);
                    reject(new Error('The browser could not decode the recording.'));
                },
                { once: true }
            );
            audio.preload = 'auto';
            audio.src = objectUrl;
            audio.load();
        });
    } catch (error) {
        throw new VipassanaVoiceError('WTC-AUD-005', 'audio-validation', 'The recording is incomplete or unreadable and was not sent for transcription.', {
            audioBytes: audioBlob.size,
            errorName: error?.name || null,
        });
    } finally {
        audio.removeAttribute('src');
        audio.load();
        URL.revokeObjectURL(objectUrl);
    }
}

async function sendRuntimeMessage(message) {
    return new Promise((resolve, reject) => {
        try {
            requireExtensionContext('runtime-message');
            if (typeof chrome.runtime.sendMessage !== 'function') {
                throw new Error('Extension context invalidated.');
            }
            chrome.runtime.sendMessage(message, (response) => {
                const lastError = getRuntimeLastError();
                if (lastError) {
                    const runtimeMessage = lastError.message || '';
                    if (/extension context invalidated/i.test(runtimeMessage)) {
                        reject(extensionApiFailure(lastError, 'runtime-message'));
                        return;
                    }
                    const channelClosed = /port closed|message channel closed|receiving end does not exist/i.test(runtimeMessage);
                    reject(
                        new VipassanaVoiceError(
                            channelClosed ? 'WTC-MSG-002' : 'WTC-MSG-001',
                            'extension-message',
                            channelClosed ? 'The extension message channel closed before transcription completed.' : 'The transcription request could not be sent to the extension worker.',
                            { runtimeMessage }
                        )
                    );
                    return;
                }
                if (!response || typeof response.ok !== 'boolean') {
                    reject(new VipassanaVoiceError('WTC-MSG-003', 'extension-message', 'The extension worker returned a malformed response.'));
                    return;
                }
                resolve(response);
            });
        } catch (error) {
            reject(extensionApiFailure(error, 'runtime-message'));
        }
    });
}

async function postTranscriptionRequest({ attemptId, audioBlob, prompt, translation }) {
    const audioDataUrl = await readBlobAsDataUrl(audioBlob);
    const response = await sendRuntimeMessage({
        type: VIPASSANA_VOICE_TRANSCRIBE_MESSAGE,
        attemptId,
        prompt,
        translation,
        language: navigator.language,
        fileName: audioBlob.type.includes('ogg') ? 'recording.ogg' : audioBlob.type.includes('mp4') ? 'recording.mp4' : 'recording.webm',
        fileType: audioBlob.type,
        audioDataUrl,
    });
    if (!response.ok) {
        throw new VipassanaVoiceError(response.code || 'WTC-INT-001', response.stage || 'worker', response.message || 'Transcription failed.', response.details || {});
    }
    if (response.attemptId !== attemptId || typeof response.transcript !== 'string') {
        throw new VipassanaVoiceError('WTC-MSG-003', 'extension-message', 'The extension worker response did not match this dictation attempt.');
    }
    return response;
}

class AudioRecorder {
    constructor() {
        this.recording = false;
        this.mediaRecorder = null;
        this.textarea = null;
        this.micButton = null;
        this.token = null;
        this.snippetButtons = [];
        this.keyboardShortcutListening = false;
        this.savedSelection = null;
        this.activeAttempt = null;
        this.starting = false;
    }

    async listenForKeyboardShortcut() {
        if (this.keyboardShortcutListening) {
            return;
        }
        this.keyboardShortcutListening = true;

        if (await this.shortcutEnabled()) {
            const shortcutFirstKey = await retrieveFromStorage('config_shortcut_first_key');
            const shortcutFirstModifier = await retrieveFromStorage('config_shortcut_first_modifier');
            const shortcutSecondModifier = await retrieveFromStorage('config_shortcut_second_modifier');
            document.addEventListener('keydown', (event) => {
                if (!event.repeat && shortcutFirstKey && event.code === `Key${shortcutFirstKey.toUpperCase()}`) {
                    // console.log(event);
                    if (shortcutFirstModifier && shortcutFirstModifier !== 'none' && !event[shortcutFirstModifier]) return;
                    if (shortcutSecondModifier && shortcutSecondModifier !== 'none' && !event[shortcutSecondModifier]) return;

                    event.preventDefault();

                    addMicrophoneButton(getEligibleEditorFromEvent(event) || getDeepActiveEditor(), 'main');
                    if (this.micButton?.isConnected) {
                        this.micButton.click();
                    }
                }
            });
        }
    }

    createMicButton(inputType, version) {
        this.micButton = document.createElement('button');
        this.micButton.type = 'button';
        this.micButton.dataset.vipassanaVoiceControl = 'button';
        this.micButton.setAttribute('aria-label', 'Record with Vipassana Voice');
        this.micButton.title = 'Record with Vipassana Voice';
        if (inputType === 'main') {
            this.micButton.className = `microphone_button ${version === 'PRO' ? PRO_MAIN_MICROPHONE_BUTTON_CLASSES : NON_PRO_MAIN_MICROPHONE_BUTTON_CLASSES}`;
        } else {
            this.micButton.className = `microphone_button ${SECONDARY_MICROPHONE_BUTTON_CLASSES}`;
        }
        this.micButton.innerHTML = SVG_MIC_HTML;
        this.micButton.addEventListener('mousedown', (event) => {
            event.preventDefault();
        });
        this.micButton.addEventListener('click', (e) => {
            e.preventDefault();
            this.toggleRecording();
        });
    }

    updateButtonGridPosition() {
        const textareaRows = this.textarea.clientHeight / 24;

        if (this.snippetButtons) {
            this.snippetButtons.forEach((buttonObj, index) => {
                buttonObj.y = buttonObj.initialY - (textareaRows - 1) * 1.5;
                buttonObj.button.style.transform = `translate(${buttonObj.x}rem, ${buttonObj.y}rem)`;
            });
        }
    }

    observeTextareaResize() {
        this.resizeObserver = new ResizeObserver(() => {
            this.updateButtonGridPosition();
        });
        this.resizeObserver.observe(this.textarea);
    }

    async downloadEnabled() {
        return await retrieveFromStorage('config_enable_download');
    }

    async translationEnabled() {
        return await retrieveFromStorage('config_enable_translation');
    }

    // async snippetsEnabled() {
    //     return await retrieveFromStorage('config_enable_snippets');
    // }

    async shortcutEnabled() {
        const shortcutEnabled = await retrieveFromStorage('config_enable_shortcut');
        // initialize the shortcut keys if they are not set (first time user)
        const shortcutFirstKey = await retrieveFromStorage('config_shortcut_first_key');
        const shortcutFirstModifier = await retrieveFromStorage('config_shortcut_first_modifier');
        const shortcutSecondModifier = await retrieveFromStorage('config_shortcut_second_modifier');
        if (!shortcutFirstKey && !shortcutFirstModifier && !shortcutSecondModifier) {
            const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
            if (platform.indexOf('mac') > -1) {
                await storeInStorage({
                    config_shortcut_first_modifier: 'ctrlKey',
                    config_shortcut_first_key: 'r',
                });
            } else if (platform.indexOf('win') > -1) {
                await storeInStorage({
                    config_shortcut_first_modifier: 'shiftKey',
                    config_shortcut_second_modifier: 'altKey',
                    config_shortcut_first_key: 'r',
                });
            }
        }
        return shortcutEnabled;
    }

    async getSelectedPrompt() {
        const selectedPrompt = await retrieveFromStorage('vipassana_voice_selected_prompt');
        const prompts = await retrieveFromStorage('vipassana_voice_prompts');
        // Initialize a prompt when storage is empty or points at a removed prompt.
        if (!Array.isArray(prompts) || !Number.isInteger(selectedPrompt) || !prompts[selectedPrompt]) {
            const initialPrompt = {
                title: 'Initial prompt',
                content: 'Create an accurate transcript with natural punctuation. Preserve names and technical terms.',
            };
            await storeInStorage({
                vipassana_voice_prompts: [initialPrompt],
                vipassana_voice_selected_prompt: 0,
            });
            return initialPrompt;
        } else {
            return prompts[selectedPrompt];
        }
    }

    captureSelection() {
        const editor = this.textarea;
        this.savedSelection = null;
        if (editor instanceof HTMLInputElement || editor instanceof HTMLTextAreaElement) {
            this.savedSelection = {
                type: 'text-control',
                editor,
                start: editor.selectionStart ?? editor.value.length,
                end: editor.selectionEnd ?? editor.value.length,
            };
            return;
        }

        if (editor && isContentEditableElement(editor)) {
            const selection = window.getSelection();
            if (selection?.rangeCount) {
                const range = selection.getRangeAt(0);
                if (editor.contains(range.commonAncestorContainer)) {
                    this.savedSelection = { type: 'contenteditable', editor, range: range.cloneRange() };
                }
            }
        }
    }

    async startRecording() {
        if (this.recording || this.starting) return;
        this.starting = true;
        this.captureSelection();
        const attemptId = createAttemptId();
        const startedAt = Date.now();
        let startupStage = 'microphone-acquisition';
        let stream = null;
        let mediaRecorder = null;
        const attempt = {
            id: attemptId,
            startedAt,
            initialEditor: this.textarea,
            chunks: [],
            stream: null,
            mediaRecorder: null,
            stopReason: null,
            failure: null,
            muteTimer: null,
            processing: false,
        };
        this.activeAttempt = attempt;
        emitDiagnostic('info', attemptId, 'attempt-start', null, { documentOrigin: window.location.origin });

        try {
            requireExtensionContext('recording-start');
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            attempt.stream = stream;
            const tracks = stream.getAudioTracks();
            if (!tracks.length) {
                throw new VipassanaVoiceError('WTC-MIC-002', 'microphone-acquisition', 'No audio track was provided by the selected microphone.');
            }
            startupStage = 'recorder-construction';
            this.mediaRecorder = new MediaRecorder(stream);
            mediaRecorder = this.mediaRecorder;
            attempt.mediaRecorder = mediaRecorder;
            startupStage = 'lifecycle-listeners';
            mediaRecorder.addEventListener('dataavailable', (event) => {
                attempt.chunks.push(event.data);
                emitDiagnostic('info', attemptId, 'audio-chunk', null, { bytes: event.data?.size || 0, mediaType: event.data?.type || null });
            });
            mediaRecorder.addEventListener('error', (event) => {
                const recorderError = event?.error || event;
                this.failAttempt(
                    attempt,
                    new VipassanaVoiceError('WTC-REC-004', 'recorder-runtime', 'The browser audio recorder failed while recording.', {
                        errorName: recorderError?.name || null,
                    }),
                    'recorder-failure'
                );
            });
            mediaRecorder.addEventListener('stop', () => this.completeStoppedAttempt(attempt));

            tracks.forEach((track) => {
                track.addEventListener('mute', () => {
                    emitDiagnostic('warn', attemptId, 'microphone-muted', null, { trackState: track.readyState, label: track.label || null });
                    window.clearTimeout(attempt.muteTimer);
                    attempt.muteTimer = window.setTimeout(() => {
                        if (track.muted && !attempt.failure) {
                            this.failAttempt(
                                attempt,
                                new VipassanaVoiceError('WTC-MIC-006', 'microphone-track', 'The microphone stopped providing audio and did not recover.', {
                                    muteGraceMs: MICROPHONE_MUTE_GRACE_MS,
                                }),
                                'microphone-mute-timeout'
                            );
                        }
                    }, MICROPHONE_MUTE_GRACE_MS);
                });
                track.addEventListener('unmute', () => {
                    window.clearTimeout(attempt.muteTimer);
                    attempt.muteTimer = null;
                    emitDiagnostic('info', attemptId, 'microphone-unmuted', null, { trackState: track.readyState, label: track.label || null });
                });
                track.addEventListener('ended', () => {
                    this.failAttempt(
                        attempt,
                        new VipassanaVoiceError('WTC-MIC-005', 'microphone-track', 'The microphone device disappeared while recording.', {
                            trackState: track.readyState,
                            label: track.label || null,
                        }),
                        'device-loss'
                    );
                });
                emitDiagnostic('info', attemptId, 'microphone-ready', null, {
                    label: track.label || null,
                    muted: track.muted,
                    enabled: track.enabled,
                    readyState: track.readyState,
                });
            });

            startupStage = 'recorder-start';
            this.mediaRecorder.start();
            startupStage = 'recording';
            this.setButtonState('recording');
            this.recording = true;
            this.starting = false;
            emitDiagnostic('info', attemptId, 'recording', null, { recorderState: mediaRecorder.state, mediaType: mediaRecorder.mimeType || null });
        } catch (error) {
            const failure = this.classifyStartupError(error, startupStage);
            attempt.failure = failure;
            attempt.stopReason = 'startup-failure';
            this.cleanupAttempt(attempt);
            this.starting = false;
            this.recording = false;
            this.setButtonState('ready');
            this.reportFailure(attempt, failure);
        }
    }

    stopRecording() {
        const attempt = this.activeAttempt;
        if (!attempt || !this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
            this.reportFailure(attempt || { id: null }, new VipassanaVoiceError('WTC-REC-005', 'recorder-stop', 'The recorder was not active when stop was requested.'));
            return;
        }
        if (attempt.stream?.getAudioTracks().some((track) => track.muted)) {
            this.failAttempt(
                attempt,
                new VipassanaVoiceError('WTC-MIC-006', 'microphone-track', 'The microphone was still unable to provide audio when recording stopped.'),
                'microphone-muted-at-stop'
            );
            return;
        }
        attempt.stopReason = 'user';
        emitDiagnostic('info', attempt.id, 'stop-requested', null, { reason: 'user', elapsedMs: Date.now() - attempt.startedAt });
        this.mediaRecorder.stop();
        this.recording = false;
    }

    toggleRecording() {
        if (!this.recording && !this.starting) {
            this.startRecording();
        } else {
            this.stopRecording();
        }
    }

    failAttempt(attempt, error, stopReason) {
        if (!attempt || attempt.failure || this.activeAttempt !== attempt) return;
        attempt.failure = error;
        attempt.stopReason = stopReason;
        emitDiagnostic('error', attempt.id, error.stage, error.code, { ...error.details, stopReason });
        if (attempt.mediaRecorder?.state && attempt.mediaRecorder.state !== 'inactive') {
            try {
                attempt.mediaRecorder.stop();
            } catch (stopError) {
                this.cleanupAttempt(attempt);
                this.reportFailure(attempt, error);
            }
        }
    }

    async completeStoppedAttempt(attempt) {
        if (!attempt || attempt.processing) return;
        attempt.processing = true;
        this.recording = false;
        this.starting = false;
        window.clearTimeout(attempt.muteTimer);
        try {
            if (attempt.failure) throw attempt.failure;
            if (attempt.stopReason !== 'user') {
                throw new VipassanaVoiceError('WTC-REC-004', 'recorder-runtime', 'Recording stopped without an intentional user stop.', { stopReason: attempt.stopReason || 'unknown' });
            }
            if (!attempt.chunks.length) {
                throw new VipassanaVoiceError('WTC-AUD-001', 'audio-validation', 'The recording produced no audio data.');
            }
            const mediaType = attempt.mediaRecorder?.mimeType || attempt.chunks.find((chunk) => chunk?.type)?.type || '';
            const baseMediaType = mediaType.split(';')[0].toLowerCase();
            if (!SUPPORTED_AUDIO_TYPES.includes(baseMediaType)) {
                throw new VipassanaVoiceError('WTC-AUD-003', 'audio-validation', 'The browser produced an unsupported recording format.', { mediaType });
            }
            const audioBlob = new Blob(attempt.chunks, { type: mediaType });
            if (!audioBlob.size) {
                throw new VipassanaVoiceError('WTC-AUD-002', 'audio-validation', 'The recording is empty.');
            }
            await validateRecordedAudio(audioBlob);
            emitDiagnostic('info', attempt.id, 'audio-validated', null, {
                audioBytes: audioBlob.size,
                chunkCount: attempt.chunks.length,
                mediaType,
                recordingMs: Date.now() - attempt.startedAt,
            });
            if (await this.downloadEnabled()) downloadFile(audioBlob);

            this.setButtonState('loading');
            const storedPrompt = await this.getSelectedPrompt();
            const response = await postTranscriptionRequest({
                attemptId: attempt.id,
                audioBlob,
                prompt: storedPrompt.content,
                translation: Boolean(await this.translationEnabled()),
            });
            emitDiagnostic('info', attempt.id, 'transcript-received', null, { httpStatus: response.status, ...response.timings });
            this.insertTextResult(response.transcript, attempt);
            emitDiagnostic('info', attempt.id, 'insertion-success', null, { targetType: this.textarea?.tagName?.toLowerCase() || 'contenteditable' });
            showStatus(`Transcription inserted · ${attempt.id.slice(0, 8)}`, 'success');
        } catch (error) {
            this.reportFailure(attempt, toVipassanaError(error));
        } finally {
            this.cleanupAttempt(attempt);
            this.setButtonState('ready');
        }
    }

    classifyStartupError(error, stage) {
        if (error instanceof VipassanaVoiceError) return error;
        const mapping = {
            NotAllowedError: ['WTC-MIC-001', 'Microphone permission was denied.'],
            NotFoundError: ['WTC-MIC-002', 'No microphone device was found.'],
            NotReadableError: ['WTC-MIC-003', 'The microphone is unavailable or already in use.'],
            AbortError: ['WTC-MIC-003', 'The microphone could not be opened.'],
            OverconstrainedError: ['WTC-MIC-004', 'The selected microphone cannot satisfy the requested audio constraints.'],
            NotSupportedError: ['WTC-REC-001', 'This browser does not support the required audio recorder.'],
        };
        const [code, message] = mapping[error?.name] || (stage === 'recorder-start' || stage === 'recorder-construction'
            ? ['WTC-REC-003', 'The browser audio recorder could not start.']
            : ['WTC-MIC-007', 'The microphone could not be acquired.']);
        return new VipassanaVoiceError(code, stage, message, { errorName: error?.name || null });
    }

    cleanupAttempt(attempt) {
        window.clearTimeout(attempt?.muteTimer);
        attempt?.stream?.getTracks().forEach((track) => {
            if (track.readyState !== 'ended') track.stop();
        });
        if (this.activeAttempt === attempt) this.activeAttempt = null;
        if (this.mediaRecorder === attempt?.mediaRecorder) this.mediaRecorder = null;
        this.recording = false;
        this.starting = false;
    }

    reportFailure(attempt, error) {
        const failure = toVipassanaError(error);
        emitDiagnostic('error', attempt?.id || null, failure.stage, failure.code, failure.details);
        showStatus(`[${failure.code}] ${failure.message}${attempt?.id ? ` · ${attempt.id.slice(0, 8)}` : ''}`, 'error');
    }

    resolveInsertionEditor(attempt) {
        const candidates = [
            getDeepActiveEditor(),
            isChatGPTPage() ? findChatGPTEditor() : null,
            this.textarea,
            lastFocusedEditor,
            mountedEditor,
            attempt?.initialEditor,
        ];
        return candidates.find((candidate, index) => candidate && candidate.isConnected && isEligibleEditor(candidate) && candidates.indexOf(candidate) === index) || null;
    }

    insertTextResult(resultText, attempt) {
        if (typeof resultText !== 'string' || !resultText.trim()) {
            throw new VipassanaVoiceError('WTC-ASR-002', 'response-validation', 'The transcription service returned no usable transcript.');
        }
        const inputElement = this.resolveInsertionEditor(attempt);
        if (!inputElement) {
            throw new VipassanaVoiceError('WTC-UI-001', 'insertion', 'No usable browser editor is available for the transcript.');
        }
        this.textarea = inputElement;

        if (inputElement instanceof HTMLInputElement || inputElement instanceof HTMLTextAreaElement) {
            inputElement.focus();
            const useSavedSelection = this.savedSelection?.type === 'text-control' && this.savedSelection.editor === inputElement;
            const start = useSavedSelection ? this.savedSelection.start : inputElement.selectionStart ?? inputElement.value.length;
            const end = useSavedSelection ? this.savedSelection.end : inputElement.selectionEnd ?? inputElement.value.length;
            const nextValue = `${inputElement.value.slice(0, start)}${resultText}${inputElement.value.slice(end)}`;
            const valuePrototype = inputElement instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const valueSetter = Object.getOwnPropertyDescriptor(valuePrototype, 'value')?.set;
            if (valueSetter) {
                valueSetter.call(inputElement, nextValue);
            } else {
                inputElement.value = nextValue;
            }
            const cursorPosition = start + resultText.length;
            try {
                inputElement.setSelectionRange(cursorPosition, cursorPosition);
            } catch (error) {
                // Some text-like input types, including email, do not expose a selectable caret.
            }
            if (inputElement.value !== nextValue) {
                throw new VipassanaVoiceError('WTC-UI-003', 'insertion', 'The browser text field rejected the transcript.');
            }
        } else if (isContentEditableElement(inputElement)) {
            inputElement.focus();
            const selection = window.getSelection();
            if (!selection) {
                throw new VipassanaVoiceError('WTC-UI-002', 'insertion', 'The browser selection is unavailable for this editor.');
            }
            let range = this.savedSelection?.type === 'contenteditable' && this.savedSelection.editor === inputElement ? this.savedSelection.range : null;
            if (!range || !inputElement.contains(range.commonAncestorContainer)) {
                range = document.createRange();
                range.selectNodeContents(inputElement);
                range.collapse(false);
            }
            range.deleteContents();
            const textNode = document.createTextNode(resultText);
            range.insertNode(textNode);
            range.setStartAfter(textNode);
            range.collapse(true);
            selection.removeAllRanges();
            selection.addRange(range);
            if (!textNode.isConnected) {
                throw new VipassanaVoiceError('WTC-UI-003', 'insertion', 'The browser editor rejected the transcript.');
            }
        } else {
            throw new VipassanaVoiceError('WTC-UI-003', 'insertion', 'The active browser editor is unsupported.');
        }

        this.savedSelection = null;
        const inputEvent =
            typeof InputEvent === 'function'
                ? new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertText', data: resultText })
                : new Event('input', { bubbles: true });
        inputElement.dispatchEvent(inputEvent);
        return true;
    }

    setButtonState(state) {
        const hoverClasses = ['hover:bg-gray-100', 'dark:hover:text-gray-400', 'dark:hover:bg-gray-900'];
        switch (state) {
            case 'recording':
                this.micButton.disabled = false;
                this.micButton.innerHTML = SVG_MIC_SPINNING_HTML;
                break;
            case 'loading':
                this.micButton.disabled = true;
                this.micButton.innerHTML = SVG_SPINNER_HTML;
                this.micButton.classList.remove(...hoverClasses);
                break;
            case 'ready':
            default:
                this.micButton.disabled = false;
                this.micButton.innerHTML = SVG_MIC_HTML;
                this.micButton.classList.add(...hoverClasses);
                break;
        }
    }
}

let globalRecorder = null;
let microphoneMount = null;
let mountedEditor = null;
let mountedComposer = null;
let lastFocusedEditor = null;
let composerObserver = null;
let pendingReconcileFrame = null;
let pendingPreferredEditor = null;
let pendingBlurTimeout = null;
let initialized = false;

function ensureGlobalRecorder() {
    if (!globalRecorder) {
        globalRecorder = new AudioRecorder();
        globalRecorder.listenForKeyboardShortcut();
    }
    return globalRecorder;
}

function createMicrophoneMount(inputType) {
    const recorder = ensureGlobalRecorder();
    recorder.createMicButton(inputType, 'NON-PRO');

    const wrapper = document.createElement('div');
    wrapper.id = 'vipassana-voice-control-root';
    wrapper.setAttribute(MIC_ROOT_ATTRIBUTE, '');
    wrapper.className = 'vipassana-voice-mic-wrapper relative flex items-center';

    const micContainer = document.createElement('div');
    micContainer.className = 'vipassana-voice-mic-container min-w-9';
    micContainer.appendChild(recorder.micButton);

    wrapper.appendChild(micContainer);
    updateRuntimeState({ controlCreated: true });

    return { wrapper };
}

function clearFloatingPosition(wrapper) {
    wrapper.classList.remove('vipassana-voice-floating-control');
    delete wrapper.dataset.vipassanaVoicePositionAnchor;
    wrapper.style.removeProperty('display');
    wrapper.style.removeProperty('left');
    wrapper.style.removeProperty('top');
}

function positionFloatingControl(editor) {
    if (!microphoneMount?.wrapper.isConnected || !editor?.isConnected) {
        return false;
    }
    if (!isVisibleEditor(editor)) {
        microphoneMount.wrapper.style.display = 'none';
        return true;
    }
    microphoneMount.wrapper.style.removeProperty('display');

    const positionAnchor = getEditorPositionAnchor(editor);
    const rect = positionAnchor.getBoundingClientRect();
    const controlSize = 36;
    const gap = 6;
    const viewportPadding = 8;
    const fitsOnRight = rect.right + gap + controlSize <= window.innerWidth - viewportPadding;
    const left = fitsOnRight
        ? rect.right + gap
        : Math.max(viewportPadding, Math.min(window.innerWidth - controlSize - viewportPadding, rect.right - controlSize - gap));
    const top = Math.max(
        viewportPadding,
        Math.min(window.innerHeight - controlSize - viewportPadding, rect.top + (rect.height - controlSize) / 2)
    );

    microphoneMount.wrapper.style.left = `${Math.round(left)}px`;
    microphoneMount.wrapper.style.top = `${Math.round(top)}px`;
    microphoneMount.wrapper.dataset.vipassanaVoicePositionAnchor = positionAnchor === editor ? 'editor' : 'terminal-panel';
    return true;
}

function mountFloatingControl(editor, inputType) {
    if (!editor || !isVisibleEditor(editor)) {
        return false;
    }

    const recorder = ensureGlobalRecorder();
    if (!microphoneMount) {
        microphoneMount = createMicrophoneMount(inputType);
    }

    const { wrapper } = microphoneMount;
    document.querySelectorAll(MIC_ROOT_SELECTOR).forEach((root) => {
        if (root !== wrapper) {
            root.remove();
        }
    });
    if (wrapper.parentElement !== document.body) {
        document.body.appendChild(wrapper);
    }
    wrapper.classList.add('vipassana-voice-floating-control');
    wrapper.dataset.vipassanaVoiceMountStrategy = 'focused-field';
    recorder.textarea = editor;
    mountedEditor = editor;
    mountedComposer = null;
    lastFocusedEditor = editor;
    positionFloatingControl(editor);
    updateRuntimeState({
        editorFound: true,
        composerFound: false,
        actionAreaFound: true,
        controlCreated: true,
        controlConnected: recorder.micButton.isConnected,
        controlVisible: isControlVisible(recorder.micButton),
        survivesRerender: recorder.micButton.isConnected,
    });
    return true;
}

function isRecorderBusy() {
    return Boolean(globalRecorder?.recording || globalRecorder?.starting || globalRecorder?.activeAttempt);
}

function removeMicrophoneControl() {
    if (isRecorderBusy() && microphoneMount?.wrapper.isConnected) {
        return;
    }
    microphoneMount?.wrapper.remove();
    mountedEditor = null;
    mountedComposer = null;
    updateRuntimeState({
        editorFound: false,
        composerFound: false,
        actionAreaFound: false,
        controlCreated: Boolean(microphoneMount),
        controlConnected: false,
        controlVisible: false,
        survivesRerender: false,
    });
}

function addMicrophoneButton(preferredTarget = null, inputType = 'main') {
    try {
        const preferredEditor = getEligibleEditorFromTarget(preferredTarget);
        let context = null;
        if (isChatGPTPage()) {
            const preferredChatGPTEditor = getChatGPTEditorFromTarget(preferredEditor);
            const preferredComposer = preferredChatGPTEditor ? findChatGPTComposer(preferredChatGPTEditor) : null;
            const preferredActionArea = preferredComposer ? findChatGPTActionArea(preferredComposer) : null;
            if (preferredEditor && !preferredActionArea) {
                return mountFloatingControl(preferredEditor, inputType);
            }
            context = getChatGPTComposerContext(preferredTarget);
        }
        if (!context) {
            const genericEditor = preferredEditor || getDeepActiveEditor();
            if (genericEditor) {
                if (mountFloatingControl(genericEditor, inputType)) {
                    return true;
                }
            }
            removeMicrophoneControl();
            return false;
        }

        const recorder = ensureGlobalRecorder();
        if (!microphoneMount) {
            microphoneMount = createMicrophoneMount(inputType);
        }

        document.querySelectorAll(MIC_ROOT_SELECTOR).forEach((root) => {
            if (root !== microphoneMount.wrapper) {
                root.remove();
            }
        });

        const { editor, composer, actions, before, strategy } = context;
        const { wrapper } = microphoneMount;
        clearFloatingPosition(wrapper);
        const insertionReference = before === wrapper ? wrapper.nextSibling : before;
        const needsMove = wrapper.parentElement !== actions || (insertionReference && wrapper.nextSibling !== insertionReference);

        if (needsMove) {
            actions.insertBefore(wrapper, insertionReference);
        }

        wrapper.dataset.vipassanaVoiceMountStrategy = strategy;
        recorder.textarea = editor;
        mountedEditor = editor;
        mountedComposer = composer;
        updateRuntimeState({
            controlCreated: true,
            controlConnected: recorder.micButton.isConnected,
            controlVisible: isControlVisible(recorder.micButton),
        });

        window.setTimeout(() => {
            updateRuntimeState({
                controlConnected: recorder.micButton.isConnected,
                controlVisible: isControlVisible(recorder.micButton),
                survivesRerender: recorder.micButton.isConnected && document.contains(recorder.micButton),
            });
        }, 250);
        return true;
    } catch (error) {
        console.log('[Vipassana Voice] Non-critical error in button addition:', error);
        return false;
    }
}

function scheduleComposerReconcile(preferredTarget = null) {
    const preferredEditor = getEligibleEditorFromTarget(preferredTarget);
    if (preferredEditor) {
        pendingPreferredEditor = preferredEditor;
    }

    if (pendingReconcileFrame !== null) {
        return;
    }

    pendingReconcileFrame = window.requestAnimationFrame(() => {
        pendingReconcileFrame = null;
        const target = pendingPreferredEditor;
        pendingPreferredEditor = null;
        addMicrophoneButton(target, 'main');
    });
}

function elementHasComposerSignal(node) {
    if (!(node instanceof Element)) {
        return false;
    }

    const signalSelector = `${EDITOR_SELECTOR}, ${CHATGPT_COMPOSER_SELECTOR}, ${COMPOSER_CONTROL_SELECTOR}, ${MIC_ROOT_SELECTOR}`;
    return node.matches(signalSelector) || Boolean(node.querySelector(signalSelector));
}

function mutationsAffectComposer(mutations) {
    return mutations.some((mutation) => {
        if (mutation.type === 'attributes') {
            const target = mutation.target;
            return (
                elementHasComposerSignal(target) ||
                (target instanceof Element && Boolean(target.querySelector(EDITOR_SELECTOR))) ||
                target === mountedComposer ||
                target === mountedEditor
            );
        }

        return [...mutation.addedNodes, ...mutation.removedNodes].some(elementHasComposerSignal);
    });
}

function observeDOM() {
    try {
        if (composerObserver) {
            return;
        }

        composerObserver = new MutationObserver((mutations) => {
            if (!document?.documentElement) {
                return;
            }
            if (microphoneMount && !microphoneMount.wrapper.isConnected) {
                updateRuntimeState({ controlConnected: false, controlVisible: false, survivesRerender: false });
            }
            if (mountedEditor && !mountedEditor.isConnected) {
                scheduleComposerReconcile(getDeepActiveEditor());
            }
            if (mutationsAffectComposer(mutations)) {
                scheduleComposerReconcile();
            }
        });
        composerObserver.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['hidden', 'aria-hidden', 'inert', 'class', 'style'],
        });

        scheduleComposerReconcile();
    } catch (error) {
        logError('Failed to observe DOM', error);
    }
}

function handleComposerInteraction(event) {
    const editor = getEligibleEditorFromEvent(event);
    if (editor) {
        if (pendingBlurTimeout !== null) {
            window.clearTimeout(pendingBlurTimeout);
            pendingBlurTimeout = null;
        }
        lastFocusedEditor = editor;
        scheduleComposerReconcile(editor);
    }
}

function handleEditorFocusOut(event) {
    if (!getEligibleEditorFromEvent(event)) {
        return;
    }
    if (pendingBlurTimeout !== null) {
        window.clearTimeout(pendingBlurTimeout);
    }
    pendingBlurTimeout = window.setTimeout(() => {
        pendingBlurTimeout = null;
        if (document?.documentElement && !getDeepActiveEditor() && !isRecorderBusy()) {
            lastFocusedEditor = null;
            pendingPreferredEditor = null;
            scheduleComposerReconcile();
        }
    }, 0);
}

function repositionFloatingControl() {
    if (microphoneMount?.wrapper.classList.contains('vipassana-voice-floating-control') && mountedEditor) {
        if (!positionFloatingControl(mountedEditor)) {
            removeMicrophoneControl();
        }
    }
}

async function init() {
    try {
        if (initialized) {
            return;
        }
        initialized = true;
        updateRuntimeState({ initialized: true });

        if (TESTING) {
            chrome.storage.sync.clear();
        }

        ensureGlobalRecorder();
        if (isChatGPTPage()) {
            observeDOM();
        } else {
            scheduleComposerReconcile(getDeepActiveEditor());
        }
        document.addEventListener('click', handleComposerInteraction);
        document.addEventListener('focusin', handleComposerInteraction);
        document.addEventListener('focusout', handleEditorFocusOut);
        window.addEventListener('scroll', repositionFloatingControl, true);
        window.addEventListener('resize', repositionFloatingControl);
        window.addEventListener('popstate', () => scheduleComposerReconcile());

        console.log('[Vipassana Voice] Extension initialized successfully');
    } catch (error) {
        logError('Failed to initialize extension', error);
    }
}

function downloadFile(file) {
    // set a fileName containing the current date and time in readable format (e.g. `Recording 24.03.2023 13:00.webm` for German locale, but `Recording 03/24/2023 01:00 PM.webm` for English locale)
    const fileName = `Recording ${new Date().toLocaleString('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
    })}.webm`;

    // download file
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = fileName;
    a.click();
}

init();
