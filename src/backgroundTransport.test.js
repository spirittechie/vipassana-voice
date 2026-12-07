import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.resolve(process.cwd(), 'public/background.js'), 'utf8');
const endpoint = 'https://asr.example.com/v1/audio/transcriptions';
const audioDataUrl = `data:audio/webm;base64,${btoa('audio')}`;

const response = ({ status = 200, body = JSON.stringify({ text: 'transcript' }), location = null } = {}) => ({
    status,
    ok: status >= 200 && status < 300,
    type: 'basic',
    headers: new Headers(location ? { Location: location } : {}),
    text: jest.fn(async () => body),
});

const createHarness = ({ permission = true, configuredEndpoint = endpoint, fetchImpl = jest.fn(async () => response()) } = {}) => {
    let listener;
    const storage = { transcription_api_url: configuredEndpoint, api_token: 'secret-token' };
    const chrome = {
        runtime: {
            id: 'extension-id',
            onMessage: { addListener: jest.fn((callback) => (listener = callback)) },
        },
        storage: {
            sync: {
                get: jest.fn((keys, callback) => callback({ ...storage })),
                set: jest.fn((values, callback) => {
                    Object.assign(storage, values);
                    callback?.();
                }),
            },
        },
        permissions: { contains: jest.fn((_request, callback) => callback(permission)) },
    };
    new Function('chrome', 'fetch', source)(chrome, fetchImpl);

    const send = (overrides = {}) =>
        new Promise((resolve) => {
            listener(
                {
                    type: 'vipassana_voice_transcribe_audio',
                    attemptId: 'attempt-12345678',
                    audioDataUrl,
                    fileType: 'audio/webm',
                    prompt: 'Accurate transcript',
                    language: 'en-US',
                    ...overrides,
                },
                { id: 'extension-id' },
                resolve
            );
        });
    return { chrome, fetchImpl, send };
};

beforeAll(() => {
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
    console.info.mockRestore();
    console.error.mockRestore();
});

test('uses the stored endpoint, preserves attempt identity, and returns a validated transcript', async () => {
    const harness = createHarness();
    const result = await harness.send({ requestUrl: 'https://attacker.invalid/ignored' });

    expect(result).toMatchObject({ ok: true, attemptId: 'attempt-12345678', status: 200, transcript: 'transcript' });
    expect(harness.fetchImpl).toHaveBeenCalledTimes(1);
    const [requestUrl, options] = harness.fetchImpl.mock.calls[0];
    expect(requestUrl).toBe(endpoint);
    expect(options.headers.get('X-Vipassana-Attempt-ID')).toBe('attempt-12345678');
    expect(options.headers.get('Authorization')).toBe('Bearer secret-token');
    expect(options.body.get('language')).toBe('en');
});

test('omits the transcription language for translation requests', async () => {
    const harness = createHarness();
    await expect(harness.send({ translation: true })).resolves.toMatchObject({ ok: true });
    const [, options] = harness.fetchImpl.mock.calls[0];
    expect(options.body.has('language')).toBe(false);
});

test('prevents requests when exact host permission is missing', async () => {
    const harness = createHarness({ permission: false });
    await expect(harness.send()).resolves.toMatchObject({ ok: false, code: 'WTC-CFG-003', stage: 'permission' });
    expect(harness.fetchImpl).not.toHaveBeenCalled();
});

test('a fresh installation cannot send audio until an endpoint is configured', async () => {
    const harness = createHarness({ configuredEndpoint: '' });
    await expect(harness.send()).resolves.toMatchObject({ ok: false, code: 'WTC-CFG-004', stage: 'configuration' });
    expect(harness.chrome.permissions.contains).not.toHaveBeenCalled();
    expect(harness.fetchImpl).not.toHaveBeenCalled();
});

test.each([
    [400, 'WTC-ASR-400'],
    [401, 'WTC-ASR-401'],
    [403, 'WTC-ASR-403'],
    [404, 'WTC-ASR-404'],
    [408, 'WTC-ASR-408'],
    [413, 'WTC-ASR-413'],
    [415, 'WTC-ASR-415'],
    [422, 'WTC-ASR-422'],
    [429, 'WTC-ASR-429'],
    [503, 'WTC-ASR-5XX'],
])('retains HTTP %i as an ASR response classification', async (status, code) => {
    const harness = createHarness({ fetchImpl: jest.fn(async () => response({ status, body: '{"error":"test"}' })) });
    await expect(harness.send()).resolves.toMatchObject({ ok: false, code, stage: 'http-response', details: { httpStatus: status } });
});

test('classifies fetch rejection as transport failure', async () => {
    const harness = createHarness({ fetchImpl: jest.fn(async () => Promise.reject(new TypeError('failed'))) });
    await expect(harness.send()).resolves.toMatchObject({ ok: false, code: 'WTC-NET-001', stage: 'transport' });
});

test('rejects invalid successful response JSON and missing transcript separately', async () => {
    const invalid = createHarness({ fetchImpl: jest.fn(async () => response({ body: 'not-json' })) });
    await expect(invalid.send()).resolves.toMatchObject({ ok: false, code: 'WTC-ASR-001' });

    const missing = createHarness({ fetchImpl: jest.fn(async () => response({ body: '{"text":""}' })) });
    await expect(missing.send()).resolves.toMatchObject({ ok: false, code: 'WTC-ASR-002' });
});

test('rejects a cross-origin redirect explicitly', async () => {
    const harness = createHarness({
        fetchImpl: jest.fn(async () => response({ status: 307, body: '', location: 'https://other.example/transcribe' })),
    });
    await expect(harness.send()).resolves.toMatchObject({ ok: false, code: 'WTC-CFG-005', stage: 'redirect' });
});

test('reports the explicit 25-second timeout before an HTTP response', async () => {
    jest.useFakeTimers();
    const fetchImpl = jest.fn(
        (_url, options) =>
            new Promise((_resolve, reject) => {
                options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
            })
    );
    const harness = createHarness({ fetchImpl });
    const pending = harness.send();
    for (let index = 0; index < 10 && !fetchImpl.mock.calls.length; index += 1) await Promise.resolve();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(25001);
    await Promise.resolve();
    const result = await pending;
    expect(result).toMatchObject({ ok: false, code: 'WTC-NET-002', stage: 'transport' });
    jest.useRealTimers();
});
