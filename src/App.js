/* global chrome */
import React, { useState, useEffect } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Divider from '@mui/material/Divider';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import createTheme from '@mui/material/styles/createTheme';
import themeOptions from './themeOptions';

const darkTheme = createTheme(themeOptions);

const normalizeEndpoint = (value) => {
    if (!value.trim()) throw new Error('Enter your transcription endpoint URL.');
    const url = new URL(value.trim());
    if (url.username || url.password) throw new Error('Credentials must not be embedded in the endpoint URL.');
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
        throw new Error('Use HTTPS. HTTP is allowed only for loopback development.');
    }
    url.hash = '';
    return url.toString();
};

const permissionOrigin = (endpoint) => `${new URL(endpoint).origin}/*`;

function App() {
    const [token, setToken] = useState('');
    const [transcriptionApiUrl, setTranscriptionApiUrl] = useState('');
    const [endpointStatus, setEndpointStatus] = useState({ kind: 'idle', message: '' });
    const [prompts, setPrompts] = useState([]);
    const [selectedPrompt, setSelectedPrompt] = useState('');
    const [translationEnabled, setTranslationEnabled] = useState(false);
    const [downloadEnabled, setDownloadEnabled] = useState(false);

    // overdone shortcut feature
    const alphabet = 'abcdefghijklmnopqrstuvwxyz'.split(''); // hardcoded for now, we can adjust later if alphabet changes
    const [shortcutEnabled, setShortcutEnabled] = useState(false);
    const [shortcutFirstKey, setShortcutFirstKey] = useState('none');
    // const [shortcutSecondKey, setShortcutSecondKey] = useState('none');
    const [shortcutFirstModifier, setShortcutFirstModifier] = useState('none');
    const [shortcutSecondModifier, setShortcutSecondModifier] = useState('none');

    const [promptTitle, setPromptTitle] = useState('');
    const [promptContent, setPromptContent] = useState('');

    // retrieve stored data (backwards compatibilly with old version)
    useEffect(() => {
        const retrieveState = async () => {
            await chrome.storage?.sync.get(
                [
                    'vipassana_voice_prompts',
                    'vipassana_voice_selected_prompt',
                    'api_token',
                    'transcription_api_url',
                    'config_enable_translation',
                    'config_enable_download',
                    'config_enable_shortcut',
                    'config_shortcut_first_key',
                    // 'config_shortcut_second_key',
                    'config_shortcut_first_modifier',
                    'config_shortcut_second_modifier',
                ],
                async (result) => {
                    if (result.api_token) {
                        setToken(result.api_token);
                    }
                    if (result.transcription_api_url) {
                        setTranscriptionApiUrl(result.transcription_api_url);
                    }

                    // first launch ever
                    if (!result.vipassana_voice_prompts) {
                        const initialPrompt = 'Create an accurate transcript with natural punctuation. Preserve names and technical terms.';
                        setPrompts([{ title: 'Initial prompt', content: initialPrompt }]);
                        setSelectedPrompt(0);
                        setPromptTitle('Initial prompt');
                        setPromptContent(initialPrompt);
                        await chrome.storage?.sync.set(
                            {
                                vipassana_voice_prompts: [{ title: 'Initial prompt', content: initialPrompt }],
                                vipassana_voice_selected_prompt: 0,
                            },
                            () => {
                                // console.log('Config stored');
                            }
                        );
                    }

                    // regular use with saved prompts in new version
                    if (result.vipassana_voice_prompts && (result.vipassana_voice_selected_prompt || result.vipassana_voice_selected_prompt === 0)) {
                        setPrompts(result.vipassana_voice_prompts);
                        setSelectedPrompt(result.vipassana_voice_selected_prompt);
                        setPromptTitle(result.vipassana_voice_prompts[result.vipassana_voice_selected_prompt]?.title || '');
                        setPromptContent(result.vipassana_voice_prompts[result.vipassana_voice_selected_prompt]?.content || '');
                    }

                    // shortcuts config on first launch
                    if (!result.config_shortcut_first_key && !result.config_shortcut_first_modifier && !result.config_shortcut_second_modifier) {
                        const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
                        // we set default for windows and mac separately
                        if (platform.indexOf('mac') > -1) {
                            setShortcutFirstModifier('ctrlKey');
                            setShortcutFirstKey('r');
                            await chrome.storage?.sync.set(
                                {
                                    config_shortcut_first_modifier: 'ctrlKey',
                                    config_shortcut_first_key: 'r',
                                },
                                () => {
                                    // console.log('Config stored');
                                }
                            );
                        } else if (platform.indexOf('win') > -1) {
                            setShortcutFirstModifier('shiftKey');
                            setShortcutSecondModifier('altKey');
                            setShortcutFirstKey('r');
                            await chrome.storage?.sync.set(
                                {
                                    config_shortcut_first_modifier: 'shiftKey',
                                    config_shortcut_second_modifier: 'altKey',
                                    config_shortcut_first_key: 'r',
                                },
                                () => {
                                    // console.log('Config stored');
                                }
                            );
                        }
                    }

                    if (result.config_enable_translation) {
                        setTranslationEnabled(result.config_enable_translation);
                    }
                    if (result.config_enable_download) {
                        setDownloadEnabled(result.config_enable_download);
                    }
                    if (result.config_enable_shortcut) {
                        setShortcutEnabled(result.config_enable_shortcut);
                    }
                    if (result.config_shortcut_first_key) {
                        setShortcutFirstKey(result.config_shortcut_first_key);
                    }
                    // if (result.config_shortcut_second_key) {
                    //     setShortcutSecondKey(result.config_shortcut_second_key);
                    // }
                    if (result.config_shortcut_first_modifier) {
                        setShortcutFirstModifier(result.config_shortcut_first_modifier);
                    }
                    if (result.config_shortcut_second_modifier) {
                        setShortcutSecondModifier(result.config_shortcut_second_modifier);
                    }
                }
            );
        };
        retrieveState();
    }, []);

    // update prompt title and content when selected prompt changes (just in case you forget to click save)
    useEffect(() => {
        if (Number.isInteger(selectedPrompt) && selectedPrompt >= 0) {
            const timeout = setTimeout(() => {
                setPrompts((currentPrompts) => {
                    const updatedPrompts = [...currentPrompts];
                    updatedPrompts[selectedPrompt] = { title: promptTitle, content: promptContent };
                    chrome.storage?.sync.set({ vipassana_voice_prompts: updatedPrompts });
                    return updatedPrompts;
                });
            }, 500);
            return () => clearTimeout(timeout);
        }
    }, [promptTitle, promptContent, selectedPrompt]);

    const handleSelectedPromptChange = (event) => {
        setSelectedPrompt(event.target.value);
        setPromptTitle(prompts[event.target.value]?.title || '');
        setPromptContent(prompts[event.target.value]?.content || '');
        const timeout = setTimeout(() => {
            chrome.storage?.sync.set(
                {
                    vipassana_voice_selected_prompt: event.target.value,
                },
                () => {
                    // console.log('Config stored:', { selectedPrompt: event.target.value });
                }
            );
        }, 500);
        return () => clearTimeout(timeout);
    };

    const handleSavePrompt = () => {
        const promptsCopy = [...prompts];
        promptsCopy[selectedPrompt] = { title: promptTitle, content: promptContent };
        setPrompts(promptsCopy);
        chrome.storage?.sync.set(
            {
                vipassana_voice_prompts: promptsCopy,
                vipassana_voice_selected_prompt: selectedPrompt,
            },
            () => {
                // console.log('Config stored:', { token, prompts: promptsCopy });
            }
        );
    };

    const handleRemovePrompt = () => {
        if (Number.isInteger(selectedPrompt) && selectedPrompt >= 0) {
            const promptsCopy = prompts.filter((_, i) => i !== selectedPrompt);
            setPrompts(promptsCopy);
            setSelectedPrompt('');
            setPromptTitle('');
            setPromptContent('');

            chrome.storage?.sync.set(
                {
                    vipassana_voice_prompts: promptsCopy,
                    vipassana_voice_selected_prompt: '',
                },
                () => {
                    // console.log('Config stored:', { token, prompts: promptsCopy });
                }
            );
        }
    };

    const handleToggleTranslation = (event) => {
        setTranslationEnabled(event.target.checked);
        chrome.storage?.sync.set({ config_enable_translation: event.target.checked }, () => {
            // console.log('Config stored:', { config_enable_translation: event.target.checked });
        });
    };

    const handleToggleShortcut = (event) => {
        setShortcutEnabled(event.target.checked);
        chrome.storage?.sync.set({ config_enable_shortcut: event.target.checked }, () => {
            // console.log('Config stored:', { config_enable_translation: event.target.checked });
        });
    };

    const handleToggleDownload = (event) => {
        setDownloadEnabled(event.target.checked);
        chrome.storage?.sync.set({ config_enable_download: event.target.checked }, () => {
            // console.log('Config stored:', { config_enable_download: event.target.checked });
        });
    };

    const handleTokenChange = (event) => {
        setToken(event.target.value);
        chrome.storage?.sync.set({ api_token: event.target.value }, () => {
            // console.log('Config stored:', { api_token: event.target.value });
        });
    };

    const handleSaveEndpoint = async () => {
        setEndpointStatus({ kind: 'working', message: 'Validating endpoint…' });
        try {
            const endpoint = normalizeEndpoint(transcriptionApiUrl);
            const origin = new URL(endpoint).origin;
            const granted = await new Promise((resolve, reject) => {
                chrome.permissions.request({ origins: [permissionOrigin(endpoint)] }, (allowed) => {
                    if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
                    else resolve(allowed);
                });
            });
            if (!granted) throw new Error('Endpoint permission was denied.');
            const existing = await chrome.storage.sync.get('transcription_api_url');
            await chrome.storage.sync.set({ transcription_api_url: endpoint });
            const previousEndpoint = existing.transcription_api_url;
            if (previousEndpoint) {
                try {
                    const previousOrigin = new URL(previousEndpoint).origin;
                    if (previousOrigin !== origin) {
                        await new Promise((resolve) => chrome.permissions.remove({ origins: [`${previousOrigin}/*`] }, resolve));
                    }
                } catch (error) {
                    // Invalid historical values have no permission that needs retaining.
                }
            }
            setTranscriptionApiUrl(endpoint);
            setEndpointStatus({ kind: 'success', message: `Saved with permission for ${origin}` });
        } catch (error) {
            setEndpointStatus({ kind: 'error', message: error.message || 'Endpoint could not be saved.' });
        }
    };

    const handleShortcutFirstModifierChange = (event) => {
        setShortcutFirstModifier(event.target.value);
        chrome.storage?.sync.set({ config_shortcut_first_modifier: event.target.value }, () => {
            // console.log('Config stored:', { config_shortcut_first_modifier: event.target.value });
        });
    };

    const handleShortcutSecondModifierChange = (event) => {
        setShortcutSecondModifier(event.target.value);
        chrome.storage?.sync.set({ config_shortcut_second_modifier: event.target.value }, () => {
            // console.log('Config stored:', { config_shortcut_second_modifier: event.target.value });
        });
    };
    const handleShortcutFirstKeyChange = (event) => {
        setShortcutFirstKey(event.target.value);
        chrome.storage?.sync.set({ config_shortcut_first_key: event.target.value }, () => {
            // console.log('Config stored:', { config_shortcut_first_key: event.target.value });
        });
    };

    // const handleShortcutSecondKeyChange = (event) => {
    //     setShortcutSecondKey(event.target.value);
    //     chrome.storage?.sync.set({ config_shortcut_second_key: event.target.value }, () => {
    //         // console.log('Config stored:', { config_shortcut_second_key: event.target.value });
    //     });
    // };

    return (
        <>
            <ThemeProvider theme={darkTheme}>
                <CssBaseline />
                <Box display="flex" flexWrap="wrap" width="25rem" gap=".5rem" margin="1rem" paddingRight={2} alignItems="center">
                    <Box width="100%" paddingBottom={1}>
                        <Typography variant="h5" textAlign="center" color="primary" gutterBottom>
                            Vipassana Voice
                        </Typography>
                        <Typography variant="body2" textAlign="center" color="text.secondary">
                            Thoughtful voice transcription across the web
                        </Typography>
                    </Box>
                    <Box width="100%" paddingBottom={1}>
                        <TextField
                            fullWidth
                            label="Transcription API URL"
                            id="transcription-api-url"
                            value={transcriptionApiUrl}
                            onChange={(event) => {
                                setTranscriptionApiUrl(event.target.value);
                                setEndpointStatus({ kind: 'idle', message: 'Save to validate and grant access to this exact origin.' });
                            }}
                            placeholder="https://asr.example.com/v1/audio/transcriptions"
                            size="small"
                            type="url"
                            error={endpointStatus.kind === 'error'}
                            helperText={endpointStatus.message || 'Enter your own endpoint. Use HTTPS or loopback HTTP for development.'}
                        />
                        <Button onClick={handleSaveEndpoint} variant="outlined" fullWidth sx={{ marginTop: 1 }}>
                            Save and Authorize Endpoint
                        </Button>
                    </Box>
                    <Box width="100%" paddingBottom={1}>
                        <TextField
                            fullWidth
                            label="API Token (optional)"
                            id="token"
                            value={token}
                            onChange={handleTokenChange}
                            placeholder="Leave blank unless your server requires a token"
                            size="small"
                            type={token.length > 0 ? 'password' : 'text'}
                        />
                    </Box>
                    <Divider
                        component="div"
                        sx={{
                            width: '100%',
                            height: '1px',
                        }}
                    />
                    <Box width="100%" paddingTop={1}>
                        <FormControl fullWidth>
                            <InputLabel id="select-prompt-label">Select Prompt</InputLabel>
                            <Select
                                label="Select Prompt"
                                labelId="select-prompt-label"
                                value={selectedPrompt}
                                onChange={handleSelectedPromptChange}
                                size="small"
                            >
                                {prompts.map((_prompt, index) => (
                                    <MenuItem key={index} value={index}>
                                        {_prompt.title || 'Untitled'}
                                    </MenuItem>
                                ))}
                                <MenuItem value={prompts.length}>Add New Prompt</MenuItem>
                            </Select>
                        </FormControl>
                    </Box>
                    <Box width="100%">
                        <TextField label="Title" id="title" fullWidth value={promptTitle} onChange={(e) => setPromptTitle(e.target.value)} size="small" />
                    </Box>
                    <Box width="100%">
                        <TextField
                            label="Content"
                            id="content"
                            fullWidth
                            value={promptContent}
                            onChange={(e) => setPromptContent(e.target.value)}
                            helperText="Boost words recognition according to provided context."
                            size="small"
                            multiline
                            minRows={10}
                        />
                    </Box>
                    <Box flexGrow={1} paddingBottom={1}>
                        <Button onClick={handleSavePrompt} fullWidth variant="outlined">
                            Save Prompt
                        </Button>
                    </Box>
                    <Box paddingBottom={1}>
                        <Button onClick={handleRemovePrompt} color="error" variant="outlined">
                            Remove Prompt
                        </Button>
                    </Box>
                    <Divider
                        component="div"
                        sx={{
                            width: '100%',
                            height: '1px',
                        }}
                    />
                    <Box width="100%" paddingTop={1}>
                        <Typography variant="h5" textAlign="center">
                            Config:
                        </Typography>
                    </Box>
                    <Box width="100%">
                        <FormControlLabel
                            control={<Switch checked={shortcutEnabled} onChange={handleToggleShortcut} />}
                            label="Enable Microphone Toggle Shortcut"
                        />
                        <FormHelperText>Requires page refresh on an any change.</FormHelperText>
                    </Box>
                    {shortcutEnabled && (
                        <>
                            <Box width="35%">
                                <FormControl fullWidth>
                                    <InputLabel id="select-modifier1-label">Modifier 1</InputLabel>
                                    <Select
                                        label="Modifier 1"
                                        labelId="select-modifier1-label"
                                        value={shortcutFirstModifier}
                                        onChange={handleShortcutFirstModifierChange}
                                        size="small"
                                    >
                                        <MenuItem value="none">None</MenuItem>
                                        <MenuItem value="ctrlKey">Ctrl</MenuItem>
                                        <MenuItem value="shiftKey">Shift</MenuItem>
                                        <MenuItem value="metaKey">Metakey (⊞ on Windows / ⌘ on Mac)</MenuItem>
                                        <MenuItem value="altKey">Altkey (alt on Windows / ⌥ on Mac)</MenuItem>
                                    </Select>
                                </FormControl>
                            </Box>
                            <Box width="35%">
                                <FormControl fullWidth>
                                    <InputLabel id="select-modifier2-label">Modifier 2</InputLabel>
                                    <Select
                                        label="Modifier 2"
                                        labelId="select-modifier2-label"
                                        value={shortcutSecondModifier}
                                        onChange={handleShortcutSecondModifierChange}
                                        size="small"
                                    >
                                        <MenuItem value="none">None</MenuItem>
                                        <MenuItem value="ctrlKey">Ctrl</MenuItem>
                                        <MenuItem value="shiftKey">Shift</MenuItem>
                                        <MenuItem value="metaKey">Metakey (⊞ on Windows / ⌘ on Mac)</MenuItem>
                                        <MenuItem value="altKey">Altkey (alt on Windows / ⌥ on Mac)</MenuItem>
                                    </Select>
                                </FormControl>
                            </Box>
                            <Box width="15%" flexGrow={1}>
                                <FormControl fullWidth>
                                    <InputLabel id="select-key1-label">Key</InputLabel>
                                    <Select
                                        required={true}
                                        label="Key"
                                        labelId="select-key1-label"
                                        value={shortcutFirstKey}
                                        onChange={handleShortcutFirstKeyChange}
                                        size="small"
                                    >
                                        {/* <MenuItem value="none">None</MenuItem> */}
                                        {alphabet.map((letter) => (
                                            <MenuItem key={letter} value={letter}>
                                                {letter.toUpperCase()}
                                            </MenuItem>
                                        ))}
                                    </Select>
                                </FormControl>
                            </Box>
                        </>
                    )}
                    <Box width="100%">
                        <FormControlLabel control={<Switch checked={translationEnabled} onChange={handleToggleTranslation} />} label="Enable Translation" />
                        <FormHelperText>Translate any input language to English</FormHelperText>
                    </Box>
                    <Box width="100%">
                        <FormControlLabel control={<Switch checked={downloadEnabled} onChange={handleToggleDownload} />} label="Enable File Download" />
                        <FormHelperText>Download sound file with recording</FormHelperText>
                    </Box>
                </Box>
            </ThemeProvider>
        </>
    );
}

export default App;
