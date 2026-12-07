import fs from 'fs';
import path from 'path';

const settle = async (milliseconds = 25) => {
    await new Promise((resolve) => setTimeout(resolve, milliseconds));
};

const installContentScript = () => {
    Object.defineProperty(HTMLElement.prototype, 'getClientRects', {
        configurable: true,
        value: () => [{ width: 240, height: 40 }],
    });
    Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
            x: 20,
            y: 20,
            width: 240,
            height: 40,
            top: 20,
            right: 260,
            bottom: 60,
            left: 20,
        }),
    });
    window.requestAnimationFrame = (callback) => window.setTimeout(callback, 0);

    const track = {
        kind: 'audio',
        label: 'Test microphone',
        readyState: 'live',
        enabled: true,
        muted: false,
        listeners: {},
        addEventListener(name, callback) {
            this.listeners[name] = callback;
        },
        stop: jest.fn(function stop() {
            this.readyState = 'ended';
        }),
    };
    const stream = {
        active: true,
        getAudioTracks: () => [track],
        getTracks: () => [track],
    };
    Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: jest.fn(async () => stream) },
    });

    class FakeMediaRecorder {
        constructor() {
            this.listeners = {};
            this.state = 'inactive';
            this.mimeType = 'audio/webm';
        }

        addEventListener(name, callback) {
            this.listeners[name] = callback;
        }

        start() {
            this.state = 'recording';
        }

        stop() {
            this.state = 'inactive';
            this.listeners.dataavailable?.({ data: new Blob([new Uint8Array(2048)], { type: 'audio/webm' }) });
            this.listeners.stop?.();
        }
    }
    window.MediaRecorder = FakeMediaRecorder;

    const storageValues = {
        config_enable_shortcut: false,
        config_shortcut_first_key: 'r',
        config_shortcut_first_modifier: 'none',
        config_shortcut_second_modifier: 'none',
        vipassana_voice_prompts: [{ title: 'Default', content: 'Accurate transcript' }],
        vipassana_voice_selected_prompt: 0,
        transcription_api_url: 'https://asr.example.com/v1/audio/transcriptions',
    };
    window.chrome = {
        runtime: {
            getManifest: () => ({ version: '0.3.0' }),
            sendMessage: (message, callback) => callback({ ok: true, attemptId: message.attemptId, status: 200, transcript: 'spoken words', timings: {} }),
        },
        storage: {
            sync: {
                clear: jest.fn(),
                get: (key, callback) => callback({ [key]: storageValues[key] }),
                set: (values, callback) => {
                    Object.assign(storageValues, values);
                    callback?.();
                },
            },
        },
    };

    const contentScript = fs.readFileSync(path.resolve(process.cwd(), 'public/content.js'), 'utf8');
    window.eval(contentScript);
    return navigator.mediaDevices.getUserMedia;
};

test('supports eligible fields, inserts at the selection, and excludes sensitive fields', async () => {
    document.body.innerHTML = `
        <div class="xterm">
            <textarea id="terminal-helper" class="xterm-helper-textarea" aria-label="Terminal input"></textarea>
        </div>
        <input id="message" type="text" value="hello world">
        <div id="editor" contenteditable="true">Draft</div>
        <input id="password" type="password">
        <textarea id="readonly" readonly></textarea>
    `;
    const getUserMedia = installContentScript();
    await settle();

    const terminal = document.querySelector('.xterm');
    Object.defineProperty(terminal, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
            x: 100,
            y: 100,
            width: 400,
            height: 300,
            top: 100,
            right: 500,
            bottom: 400,
            left: 100,
        }),
    });
    const terminalHelper = document.querySelector('#terminal-helper');
    Object.defineProperty(terminalHelper, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
            x: 140,
            y: 120,
            width: 1,
            height: 1,
            top: 120,
            right: 141,
            bottom: 121,
            left: 140,
        }),
    });
    terminalHelper.focus();
    await settle();
    const terminalControl = document.querySelector('[data-vipassana-voice-root]');
    expect(terminalControl.dataset.vipassanaVoicePositionAnchor).toBe('terminal-panel');
    expect(terminalControl.style.left).toBe('506px');
    expect(terminalControl.style.top).toBe('232px');

    const input = document.querySelector('#message');
    input.focus();
    input.setSelectionRange(6, 11);
    await settle();

    const root = document.querySelector('[data-vipassana-voice-root]');
    const button = root.querySelector('[data-vipassana-voice-control="button"]');
    expect(root.dataset.vipassanaVoiceMountStrategy).toBe('focused-field');
    expect(root.parentElement).toBe(document.body);

    button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    button.click();
    await settle();
    button.click();
    await settle(75);

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('hello spoken words');
    expect(input.selectionStart).toBe(input.value.length);

    document.querySelector('#editor').focus();
    await settle();
    expect(document.querySelector('[data-vipassana-voice-root]')).not.toBeNull();

    document.querySelector('#password').focus();
    await settle();
    expect(document.querySelector('[data-vipassana-voice-root]')).toBeNull();

    document.querySelector('#readonly').focus();
    await settle();
    expect(document.querySelector('[data-vipassana-voice-root]')).toBeNull();
});
