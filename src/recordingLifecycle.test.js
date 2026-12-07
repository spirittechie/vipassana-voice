import fs from 'fs';
import path from 'path';

const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
};

const waitFor = async (predicate, timeoutMs = 1000) => {
    const deadline = Date.now() + timeoutMs;
    while (!predicate() && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
};

class FakeTrack {
    constructor() {
        this.kind = 'audio';
        this.label = 'Yeti test device';
        this.readyState = 'live';
        this.enabled = true;
        this.muted = false;
        this.listeners = {};
        this.stop = jest.fn(() => {
            this.readyState = 'ended';
        });
    }

    addEventListener(name, callback) {
        (this.listeners[name] ||= []).push(callback);
    }

    emit(name) {
        if (name === 'mute') this.muted = true;
        if (name === 'unmute') this.muted = false;
        if (name === 'ended') this.readyState = 'ended';
        (this.listeners[name] || []).forEach((callback) => callback(new Event(name)));
    }
}

class FakeMediaRecorder {
    static instances = [];

    constructor(stream) {
        this.stream = stream;
        this.state = 'inactive';
        this.mimeType = 'audio/webm';
        this.listeners = {};
        this.finalChunk = new Blob([new Uint8Array(2048)], { type: 'audio/webm' });
        FakeMediaRecorder.instances.push(this);
    }

    addEventListener(name, callback) {
        (this.listeners[name] ||= []).push(callback);
    }

    emit(name, event = new Event(name)) {
        (this.listeners[name] || []).forEach((callback) => callback(event));
    }

    start() {
        this.state = 'recording';
    }

    stop() {
        this.state = 'inactive';
        if (this.finalChunk) this.emit('dataavailable', { data: this.finalChunk });
        this.emit('stop');
    }
}

const installInternals = () => {
    const storage = {
        config_enable_download: false,
        config_enable_translation: false,
        vipassana_voice_prompts: [{ title: 'Default', content: 'Accurate transcript' }],
        vipassana_voice_selected_prompt: 0,
    };
    window.chrome = {
        runtime: {
            getManifest: () => ({ version: '0.3.0' }),
            lastError: null,
            sendMessage: jest.fn((message, callback) =>
                callback({ ok: true, attemptId: message.attemptId, status: 200, transcript: 'spoken words', timings: {} })
            ),
        },
        storage: {
            sync: {
                get: (key, callback) => callback({ [key]: storage[key] }),
                set: (values, callback) => {
                    Object.assign(storage, values);
                    callback?.();
                },
            },
        },
    };
    window.MediaRecorder = FakeMediaRecorder;
    const source = fs
        .readFileSync(path.resolve(process.cwd(), 'public/content.js'), 'utf8')
        .replace('const MICROPHONE_MUTE_GRACE_MS = 3000;', 'const MICROPHONE_MUTE_GRACE_MS = 5;')
        .replace(/init\(\);\s*$/, 'window.__vipassanaTest = { AudioRecorder, VipassanaVoiceError };');
    window.eval(source);
    return window.__vipassanaTest;
};

const createRecorder = ({ getUserMedia } = {}) => {
    const track = new FakeTrack();
    const stream = { active: true, getAudioTracks: () => [track], getTracks: () => [track] };
    Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: getUserMedia || jest.fn(async () => stream) },
    });
    const recorder = new window.__vipassanaTest.AudioRecorder();
    recorder.micButton = document.createElement('button');
    document.body.appendChild(recorder.micButton);
    const editor = document.createElement('textarea');
    editor.value = 'hello ';
    document.body.appendChild(editor);
    editor.focus();
    editor.setSelectionRange(editor.value.length, editor.value.length);
    recorder.textarea = editor;
    return { recorder, track, stream, editor };
};

beforeAll(() => {
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    document.body.innerHTML = '';
    installInternals();
});

afterAll(() => {
    console.info.mockRestore();
    console.warn.mockRestore();
    console.error.mockRestore();
});

beforeEach(() => {
    document.body.innerHTML = '';
    FakeMediaRecorder.instances = [];
    window.chrome.runtime.sendMessage.mockClear();
    window.chrome.runtime.sendMessage.mockImplementation((message, callback) =>
        callback({ ok: true, attemptId: message.attemptId, status: 200, transcript: 'spoken words', timings: {} })
    );
    window.chrome.runtime.lastError = null;
});

test('normal stop produces exactly one request and carries one attempt identity end to end', async () => {
    const { recorder, editor } = createRecorder();
    await recorder.startRecording();
    const attemptId = recorder.activeAttempt.id;
    recorder.stopRecording();
    await waitFor(() => editor.value.includes('spoken words'));

    expect(window.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
    expect(window.chrome.runtime.sendMessage.mock.calls[0][0].attemptId).toBe(attemptId);
    expect(editor.value).toBe('hello spoken words');
    expect(JSON.parse(document.documentElement.dataset.vipassanaVoiceLastDiagnostic).attemptId).toBe(attemptId);
});

test('invalidated extension context fails before microphone acquisition with refresh guidance', async () => {
    const storage = window.chrome.storage;
    const getUserMedia = jest.fn();
    const { recorder } = createRecorder({ getUserMedia });
    delete window.chrome.storage;

    try {
        await recorder.startRecording();
        expect(getUserMedia).not.toHaveBeenCalled();
        expect(document.querySelector('#vipassana-voice-status').textContent).toContain('WTC-MSG-001');
        expect(document.querySelector('#vipassana-voice-status').textContent).toContain('Refresh this page');
    } finally {
        window.chrome.storage = storage;
    }
});

test('extension reload during recording is classified without uploading audio', async () => {
    const storage = window.chrome.storage;
    const { recorder } = createRecorder();
    await recorder.startRecording();
    delete window.chrome.storage;

    try {
        recorder.stopRecording();
        await waitFor(() => document.querySelector('#vipassana-voice-status')?.textContent.includes('WTC-MSG-001'));
        expect(window.chrome.runtime.sendMessage).not.toHaveBeenCalled();
        expect(document.querySelector('#vipassana-voice-status').textContent).toContain('Refresh this page');
        expect(document.querySelector('#vipassana-voice-status').textContent).not.toContain('WTC-INT-001');
    } finally {
        window.chrome.storage = storage;
    }
});

test('synchronous runtime invalidation is classified with refresh guidance', async () => {
    const { recorder } = createRecorder();
    window.chrome.runtime.sendMessage.mockImplementation(() => {
        throw new Error('Extension context invalidated.');
    });
    await recorder.startRecording();
    recorder.stopRecording();
    await waitFor(() => document.querySelector('#vipassana-voice-status')?.textContent.includes('WTC-MSG-001'));

    expect(document.querySelector('#vipassana-voice-status').textContent).toContain('Refresh this page');
    expect(document.querySelector('#vipassana-voice-status').textContent).not.toContain('WTC-INT-001');
});

test('recorder error followed by final data and stop never uploads audio', async () => {
    const { recorder } = createRecorder();
    await recorder.startRecording();
    const mediaRecorder = FakeMediaRecorder.instances[0];
    mediaRecorder.emit('error', { error: new DOMException('device failed', 'UnknownError') });
    await settle();

    expect(window.chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(document.querySelector('#vipassana-voice-status').textContent).toContain('WTC-REC-004');
});

test('unexpected track termination is device loss and never uploads audio', async () => {
    const { recorder, track } = createRecorder();
    await recorder.startRecording();
    track.emit('ended');
    await settle();

    expect(window.chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(document.querySelector('#vipassana-voice-status').textContent).toContain('WTC-MIC-005');
});

test('temporary microphone mute remains recoverable', async () => {
    const { recorder, track } = createRecorder();
    await recorder.startRecording();
    track.emit('mute');
    track.emit('unmute');
    recorder.stopRecording();
    await settle();
    expect(window.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
});

test('unrecovered mute fails as microphone condition without upload', async () => {
    const { recorder, track } = createRecorder();
    await recorder.startRecording();
    track.emit('mute');
    await settle();
    expect(window.chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(document.querySelector('#vipassana-voice-status').textContent).toContain('WTC-MIC-006');
});

test('empty recording fails before networking', async () => {
    const { recorder } = createRecorder();
    await recorder.startRecording();
    FakeMediaRecorder.instances[0].finalChunk = null;
    recorder.stopRecording();
    await settle();
    expect(window.chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(document.querySelector('#vipassana-voice-status').textContent).toContain('WTC-AUD-001');
});

test('truncated recording fails audio validation before networking', async () => {
    const { recorder } = createRecorder();
    await recorder.startRecording();
    FakeMediaRecorder.instances[0].finalChunk = new Blob([new Uint8Array(32)], { type: 'audio/webm' });
    recorder.stopRecording();
    await settle();
    expect(window.chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(document.querySelector('#vipassana-voice-status').textContent).toContain('WTC-AUD-005');
});

test('recorder startup failure cleans up acquired tracks', async () => {
    const { recorder, track } = createRecorder();
    const originalStart = FakeMediaRecorder.prototype.start;
    FakeMediaRecorder.prototype.start = function failStart() {
        throw new DOMException('failed', 'NotSupportedError');
    };
    await recorder.startRecording();
    FakeMediaRecorder.prototype.start = originalStart;
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(window.chrome.runtime.sendMessage).not.toHaveBeenCalled();
});

test('successful ASR with no remaining editor is classified as insertion failure', async () => {
    const { recorder, editor } = createRecorder();
    await recorder.startRecording();
    editor.remove();
    recorder.textarea = null;
    recorder.stopRecording();
    await waitFor(() => document.querySelector('#vipassana-voice-status')?.textContent.includes('WTC-UI-001'));
    expect(window.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
    expect(document.querySelector('#vipassana-voice-status').textContent).toContain('WTC-UI-001');
});
