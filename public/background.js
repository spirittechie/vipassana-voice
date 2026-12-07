/* global chrome */
const TRANSCRIPTION_API_URL_STORAGE_KEY = 'transcription_api_url';
const API_TOKEN_STORAGE_KEY = 'api_token';
const TRANSCRIBE_MESSAGE = 'vipassana_voice_transcribe_audio';
const VALIDATE_ENDPOINT_MESSAGE = 'vipassana_voice_validate_endpoint';
const FETCH_TIMEOUT_MS = 25000;
const MAX_SAME_ORIGIN_REDIRECTS = 5;

const ERROR_MESSAGES = {
    'WTC-CFG-004': 'Set and authorize a transcription endpoint in the Vipassana Voice popup before recording.',
    'WTC-CFG-001': 'The transcription endpoint URL is invalid.',
    'WTC-CFG-002': 'The transcription endpoint must use HTTPS. HTTP is allowed only for loopback development.',
    'WTC-CFG-003': 'Vipassana Voice does not have permission to contact the configured endpoint.',
    'WTC-CFG-005': 'The endpoint redirected to a different or unavailable origin.',
    'WTC-MSG-004': 'The recorded audio payload could not be reconstructed.',
    'WTC-NET-001': 'The transcription request failed before an HTTP response was received.',
    'WTC-NET-002': 'The transcription request exceeded the 25-second browser request limit.',
    'WTC-NET-003': 'The transcription endpoint redirect could not be followed safely.',
    'WTC-NET-004': 'The transcription response body could not be read.',
    'WTC-ASR-001': 'The transcription service returned invalid JSON.',
    'WTC-ASR-002': 'The transcription service returned no usable transcript.',
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === VALIDATE_ENDPOINT_MESSAGE) {
        validateStoredEndpoint()
            .then((endpoint) => sendResponse({ ok: true, endpoint: sanitizeEndpoint(endpoint) }))
            .catch((error) => sendResponse(errorEnvelope(error, message?.attemptId || null)));
        return true;
    }

    if (message?.type !== TRANSCRIBE_MESSAGE) {
        return false;
    }

    if (sender?.id && sender.id !== chrome.runtime.id) {
        sendResponse(errorEnvelope(createFailure('WTC-MSG-001', 'message', 'Request sender is not this extension.'), message?.attemptId));
        return false;
    }

    postTranscriptionRequest(message)
        .then(sendResponse)
        .catch((error) => sendResponse(errorEnvelope(error, message?.attemptId)));
    return true;
});

async function postTranscriptionRequest(message) {
    const attemptId = validAttemptId(message?.attemptId);
    const receivedAt = Date.now();
    const endpoint = await validateStoredEndpoint();
    const requestUrl = message.translation ? getTranslationApiUrl(endpoint) : endpoint;
    const stored = await storageGet([API_TOKEN_STORAGE_KEY]);
    const token = typeof stored[API_TOKEN_STORAGE_KEY] === 'string' ? stored[API_TOKEN_STORAGE_KEY].trim() : '';
    const audioBlob = dataUrlToBlob(message.audioDataUrl, message.fileType || 'audio/webm');

    if (!audioBlob.size) {
        throw createFailure('WTC-AUD-002', 'audio-validation', 'The reconstructed recording is empty.');
    }

    const formData = new FormData();
    formData.append('file', audioBlob, message.fileName || fileNameForType(audioBlob.type));
    formData.append('model', 'whisper-1');
    formData.append('prompt', typeof message.prompt === 'string' ? message.prompt : '');
    const language = normalizeLanguage(message.language);
    if (!message.translation && language) {
        formData.append('language', language);
    }

    const headers = new Headers({ 'X-Vipassana-Attempt-ID': attemptId });
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const fetchStartedAt = Date.now();
    diagnostic('info', attemptId, 'fetch-start', null, {
        endpoint: sanitizeEndpoint(requestUrl),
        audioBytes: audioBlob.size,
        mediaType: audioBlob.type,
        messageToFetchMs: fetchStartedAt - receivedAt,
    });

    let response;
    try {
        response = await fetchWithSafeRedirects(requestUrl, {
            method: 'POST',
            headers,
            body: formData,
            signal: controller.signal,
        });
    } catch (error) {
        clearTimeout(timeoutId);
        if (error?.name === 'AbortError') {
            throw createFailure('WTC-NET-002', 'transport', ERROR_MESSAGES['WTC-NET-002'], { elapsedMs: Date.now() - fetchStartedAt });
        }
        if (error?.code) {
            throw error;
        }
        throw createFailure('WTC-NET-001', 'transport', ERROR_MESSAGES['WTC-NET-001'], {
            errorName: error?.name || null,
            elapsedMs: Date.now() - fetchStartedAt,
        });
    }

    const headersReceivedAt = Date.now();
    let responseText;
    try {
        responseText = await response.text();
    } catch (error) {
        if (error?.name === 'AbortError') {
            throw createFailure('WTC-NET-002', 'transport', ERROR_MESSAGES['WTC-NET-002'], { elapsedMs: Date.now() - fetchStartedAt });
        }
        throw createFailure('WTC-NET-004', 'response-read', ERROR_MESSAGES['WTC-NET-004'], {
            httpStatus: response.status,
            errorName: error?.name || null,
        });
    } finally {
        clearTimeout(timeoutId);
    }
    const bodyCompletedAt = Date.now();

    if (!response.ok) {
        const code = httpErrorCode(response.status);
        throw createFailure(code, 'http-response', httpErrorMessage(response.status), {
            httpStatus: response.status,
            responseBytes: responseText.length,
            elapsedMs: bodyCompletedAt - fetchStartedAt,
        });
    }

    let body;
    try {
        body = JSON.parse(responseText);
    } catch (error) {
        throw createFailure('WTC-ASR-001', 'response-parse', ERROR_MESSAGES['WTC-ASR-001'], {
            httpStatus: response.status,
            responseBytes: responseText.length,
        });
    }

    if (typeof body?.text !== 'string' || !body.text.trim()) {
        throw createFailure('WTC-ASR-002', 'response-validation', ERROR_MESSAGES['WTC-ASR-002'], { httpStatus: response.status });
    }

    const timings = {
        messageToFetchMs: fetchStartedAt - receivedAt,
        timeToHeadersMs: headersReceivedAt - fetchStartedAt,
        responseBodyMs: bodyCompletedAt - headersReceivedAt,
        totalWorkerMs: bodyCompletedAt - receivedAt,
    };
    diagnostic('info', attemptId, 'asr-success', null, { httpStatus: response.status, ...timings });
    return { ok: true, attemptId, status: response.status, transcript: body.text, timings };
}

async function fetchWithSafeRedirects(initialUrl, options) {
    const originalOrigin = new URL(initialUrl).origin;
    let currentUrl = initialUrl;
    for (let redirectCount = 0; redirectCount <= MAX_SAME_ORIGIN_REDIRECTS; redirectCount += 1) {
        const response = await fetch(currentUrl, { ...options, redirect: 'manual' });
        if (![301, 302, 303, 307, 308].includes(response.status) && response.type !== 'opaqueredirect') {
            return response;
        }
        const location = response.headers.get('Location');
        if (!location) {
            throw createFailure('WTC-NET-003', 'redirect', ERROR_MESSAGES['WTC-NET-003']);
        }
        const redirectedUrl = new URL(location, currentUrl);
        if (redirectedUrl.origin !== originalOrigin) {
            throw createFailure('WTC-CFG-005', 'redirect', ERROR_MESSAGES['WTC-CFG-005'], {
                redirectOrigin: redirectedUrl.origin,
            });
        }
        currentUrl = redirectedUrl.toString();
    }
    throw createFailure('WTC-NET-003', 'redirect', 'The transcription endpoint exceeded the redirect limit.');
}

async function validateStoredEndpoint() {
    const stored = await storageGet([TRANSCRIPTION_API_URL_STORAGE_KEY]);
    const value = stored[TRANSCRIPTION_API_URL_STORAGE_KEY];
    if (typeof value !== 'string' || !value.trim()) {
        throw createFailure('WTC-CFG-004', 'configuration', ERROR_MESSAGES['WTC-CFG-004']);
    }
    const endpoint = normalizeEndpoint(value);
    const originPattern = `${new URL(endpoint).origin}/*`;
    const permitted = await permissionsContains({ origins: [originPattern] });
    if (!permitted) {
        throw createFailure('WTC-CFG-003', 'permission', `${ERROR_MESSAGES['WTC-CFG-003']} Reauthorize it in the Vipassana Voice popup.`, {
            endpoint: sanitizeEndpoint(endpoint),
        });
    }
    return endpoint;
}

function normalizeEndpoint(value) {
    let url;
    try {
        url = new URL(typeof value === 'string' ? value.trim() : '');
    } catch (error) {
        throw createFailure('WTC-CFG-001', 'configuration', ERROR_MESSAGES['WTC-CFG-001']);
    }
    if (url.username || url.password) {
        throw createFailure('WTC-CFG-001', 'configuration', 'Credentials must not be embedded in the endpoint URL.');
    }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
        throw createFailure('WTC-CFG-002', 'configuration', ERROR_MESSAGES['WTC-CFG-002']);
    }
    url.hash = '';
    return url.toString();
}

function getTranslationApiUrl(endpoint) {
    const url = new URL(endpoint);
    if (!/\/audio\/transcriptions\/?$/.test(url.pathname)) {
        throw createFailure('WTC-CFG-001', 'configuration', 'Translation requires an endpoint ending in /audio/transcriptions.');
    }
    url.pathname = url.pathname.replace(/\/audio\/transcriptions\/?$/, '/audio/translations');
    return url.toString();
}

function dataUrlToBlob(dataUrl, fallbackType) {
    try {
        if (typeof dataUrl !== 'string') throw new Error('Missing audio data URL');
        const commaIndex = dataUrl.indexOf(',');
        if (commaIndex < 0) throw new Error('Malformed audio data URL');
        const metadata = dataUrl.slice(0, commaIndex);
        const base64 = dataUrl.slice(commaIndex + 1);
        const match = metadata.match(/^data:([^;]+);base64$/);
        const contentType = match ? match[1] : fallbackType;
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        return new Blob([bytes], { type: contentType });
    } catch (error) {
        throw createFailure('WTC-MSG-004', 'payload-reconstruction', ERROR_MESSAGES['WTC-MSG-004'], { errorName: error?.name || null });
    }
}

function validAttemptId(value) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(value)) {
        throw createFailure('WTC-MSG-003', 'message-validation', 'The transcription request has an invalid attempt identifier.');
    }
    return value;
}

function fileNameForType(type) {
    if (type.includes('ogg')) return 'recording.ogg';
    if (type.includes('mp4')) return 'recording.mp4';
    return 'recording.webm';
}

function normalizeLanguage(value) {
    if (typeof value !== 'string') return null;
    return value.trim().toLowerCase().match(/^[a-z]{2,3}(?=[_-]|$)/)?.[0] || null;
}

function httpErrorCode(status) {
    return [400, 401, 403, 404, 408, 413, 415, 422, 429].includes(status)
        ? `WTC-ASR-${status}`
        : status >= 500
          ? 'WTC-ASR-5XX'
          : 'WTC-ASR-HTTP';
}

function httpErrorMessage(status) {
    const messages = {
        400: 'The transcription service rejected the request.',
        401: 'The transcription service rejected the API credentials.',
        403: 'The transcription service refused access.',
        404: 'The transcription endpoint was not found.',
        408: 'The transcription service timed out processing the request.',
        413: 'The recording exceeds the transcription service size limit.',
        415: 'The transcription service does not support this audio format.',
        422: 'The transcription service could not validate the recording.',
        429: 'The transcription service rate limit was reached.',
    };
    return messages[status] || (status >= 500 ? 'The transcription service returned a server error.' : `Unexpected HTTP status ${status}.`);
}

function createFailure(code, stage, message, details = {}) {
    const error = new Error(message || ERROR_MESSAGES[code] || 'Vipassana Voice failed.');
    error.code = code;
    error.stage = stage;
    error.details = details;
    return error;
}

function errorEnvelope(error, attemptId) {
    const envelope = {
        ok: false,
        attemptId: attemptId || null,
        code: error?.code || 'WTC-INT-001',
        stage: error?.stage || 'worker',
        message: error?.message || 'Unexpected extension worker error.',
        details: error?.details || {},
    };
    diagnostic('error', envelope.attemptId, envelope.stage, envelope.code, envelope.details);
    return envelope;
}

function sanitizeEndpoint(value) {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
}

function diagnostic(level, attemptId, stage, code, details = {}) {
    console[level]({
        type: 'vipassana-voice-diagnostic',
        timestamp: new Date().toISOString(),
        attemptId,
        stage,
        code,
        details,
    });
}

function storageGet(keys) {
    return new Promise((resolve) => chrome.storage.sync.get(keys, resolve));
}


function permissionsContains(permissions) {
    return new Promise((resolve) => chrome.permissions.contains(permissions, resolve));
}
