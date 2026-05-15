// ==UserScript==
// @name         Gemini Batch Exporter (Archive All Sessions)
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Automatically iterate through your Gemini chat history, export all conversations using the logic from your single_chat_export, and zip them into a local archive.
// @author       Gemini & You
// @match        https://gemini.google.com/app*
// @run-at       document-end
// @icon         https://www.google.com/s2/favicons?sz=64&domain=google.com
// @grant        GM_xmlhttpRequest
// @connect      localhost
// @require      https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js
// ==/UserScript==

(async function () {
    'use strict';
    // --- IndexedDB Wrapper ---
    const DB_NAME = 'GeminiBatchExporter';
    const STORE_NAME = 'Chats';

    function openDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, 1);
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            request.onsuccess = (event) => resolve(event.target.result);
            request.onerror = (event) => reject(event.target.error);
        });
    }

    async function saveChat(id, title, content) {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.put({ id, title, content });
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async function getAllChats() {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readonly');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async function clearChats() {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.clear();
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }
    // --- State Machine & Session Storage ---
    const STATE_KEY = 'gemini_batch_export_state';

    // state object: { isExporting: boolean, queue: Array<{id, url, title}>, current: {id, url, title}, currentIndex: number, total: number }

    function getState() {
        const data = sessionStorage.getItem(STATE_KEY);
        return data ? JSON.parse(data) : { isExporting: false, queue: [], current: null, currentIndex: 0, total: 0 };
    }

    function saveState(state) {
        sessionStorage.setItem(STATE_KEY, JSON.stringify(state));
    }

    function clearState() {
        sessionStorage.removeItem(STATE_KEY);
    }
    // --- UI Logic ---
    const CONFIG = {
        buttonText: {
            idle: 'Export Selected Chats',
            scraping: 'Exporting...',
        }
    };

    let cachedExistingIds = null;
    let existingIdsPromise = null;

    async function injectCheckboxes() {
        const state = getState();
        if (state.isExporting) return; // Don't mess with UI while exporting

        if (cachedExistingIds === null) {
            if (!existingIdsPromise) {
                // First time loading the UI, fetch existing IDs to set initial checkbox states
                existingIdsPromise = getAlreadyExportedIds();
            }
            cachedExistingIds = await existingIdsPromise;
        }

        const links = document.querySelectorAll(SELECTORS.sidebarLinks);

        links.forEach((a, index) => {
            // Check if checkbox already exists
            if (a.parentElement.querySelector('.gemini-export-checkbox')) return;

            const url = a.href;
            if (url && url.includes('/app/')) {
                const match = url.match(/\/app\/([a-zA-Z0-9_-]+)/);
                if (match) {
                    const id = match[1];
                    const cb = document.createElement('input');
                    cb.type = 'checkbox';
                    cb.className = 'gemini-export-checkbox';
                    cb.dataset.chatId = id;
                    cb.dataset.chatUrl = url;
                    cb.dataset.chatTitle = a.textContent.trim() || id;

                    // Uncheck if already exported, otherwise check by default
                    cb.checked = !cachedExistingIds.includes(id);

                    // Stop click from propagating to the link so checking the box doesn't navigate
                    cb.addEventListener('click', (e) => {
                        e.stopPropagation();
                        updateExportButtonText();
                    });

                    Object.assign(cb.style, {
                        marginRight: '8px',
                        cursor: 'pointer',
                        width: '16px',
                        height: '16px',
                        zIndex: '99',
                        flexShrink: 0
                    });

                    // Insert checkbox before the link inside its container
                    a.parentElement.style.display = 'flex';
                    a.parentElement.style.alignItems = 'center';
                    a.parentElement.insertBefore(cb, a);

                    // Visually dim the link slightly if it's already exported
                    if (cachedExistingIds.includes(id)) {
                        a.style.opacity = '0.6';
                    }
                }
            }
        });
    }

    function updateExportButtonText() {
        const btn = document.getElementById('gemini-batch-export-btn');
        if (btn && !getState().isExporting) {
            const selectedCount = document.querySelectorAll('.gemini-export-checkbox:checked').length;
            const newText = `Export Selected (${selectedCount})`;
            if (btn.textContent !== newText) {
                btn.textContent = newText;
            }
        }
    }

    function createExportButton() {
        let btn = document.getElementById('gemini-batch-export-btn');
        if (btn) return btn;

        btn = document.createElement('button');
        btn.id = 'gemini-batch-export-btn';
        btn.textContent = CONFIG.buttonText.idle;
        Object.assign(btn.style, {
            position: 'fixed', bottom: '70px', right: '20px', zIndex: '9999',
            padding: '10px 15px', border: 'none', backgroundColor: '#188038',
            color: 'white', cursor: 'pointer', borderRadius: '8px',
            boxShadow: '0 4px 6px rgba(0,0,0,0.1)',
        });

        // Ensure event listener is only added once
        btn.onclick = async (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();

            if (btn.disabled) return;
            const selectedChats = getSelectedChats();

            if (selectedChats.length === 0) {
                alert("Please select at least one chat to export.");
                return;
            }

            btn.disabled = true;
            btn.textContent = 'Initializing...';

            // Try to remove beforeunload listeners to prevent native browser prompts
            window.onbeforeunload = null;

            await startBatchExport(selectedChats);
        };

        document.body.appendChild(btn);

        // Start observing for new sidebar links being loaded to inject checkboxes
        const observer = new MutationObserver(() => {
            injectCheckboxes();
            updateExportButtonText();
        });
        // Look for changes in the document body (the sidebar loads dynamically)
        observer.observe(document.body, { childList: true, subtree: true });

        // Initial injection
        injectCheckboxes();
        updateExportButtonText();

        return btn;
    }

    function showNotification(message, duration = 3500) {
        let el = document.getElementById('gemini-exporter-notification');
        if (el) el.remove();
        const notification = Object.assign(document.createElement('div'), {
            id: 'gemini-exporter-notification', textContent: message,
            style: `position: fixed; top: 20px; left: 50%; transform: translateX(-50%); padding: 12px 24px; background-color: #1a73e8; color: white; border-radius: 8px; z-index: 10001; box-shadow: 0 4px 16px rgba(0,0,0,0.2); font-size: 16px; font-weight: 500;`
        });
        document.body.appendChild(notification);
        if (duration > 0) setTimeout(() => notification.remove(), duration);
    }
    // --- Extraction Logic from single_chat_export.js ---
    const SELECTORS = {
        chatWindow: 'chat-window, .chat-window',
        firstMessage: 'model-response, user-query',
        conversationTurn: '.conversation-container, conversation-container, [data-test-id="conversation-turn"]',
        modelResponseContainer: 'model-response',
        userQueryContainer: 'user-query',
        userQueryText: '.query-text',
        userQueryImage: 'img.user-image',
        modelResponseContent: '.markdown, message-content',
        loadingSpinner: 'mat-spinner',
        // Update selectors for deep research, thoughts, and canvas 
        deepResearchContainer: 'model-thoughts, .thoughts-container, .thoughts-content, .research-progress-indicator',
        deepResearchContent: '.content, .text-content',
        toolCodeContainer: 'tool-code-output, .tool-code-output, .code-execution-container',
        toolCodeContent: 'code, pre',
        canvasContainer: '.canvas-container, .interactive-canvas', // General canvas class names
        canvasContent: '.canvas-content, .markdown', // Inside canvas
        specialContentContainer: 'tool-code-output, .tool-code-output, structured-content-container, deep-research-confirmation-widget',
        specialContentTitle: '.title-text, .gds-title-m, .gds-title-s',
        specialContentLink: 'a.gmat-subhead-2',
        sidebarLinks: 'a[data-test-id="conversation-title"], a[data-test-id="conversation"], .recent-conversations a',
        // NEW: Immersive Mode & Canvas Selectors
        immersivePanel: 'deep-research-immersive-panel, interactive-canvas, immersive-panel, .deep-research-immersive-panel, .interactive-canvas',
        viewReportButton: '[data-test-id="view-report-button"], .view-report-button',
    };

    const logger = (msg, level = 'log') => console[level](`[Gemini Batch Exporter] ${msg}`);

    const waitForElement = (selector, timeout = 15000) => new Promise((resolve, reject) => {
        const el = document.querySelector(selector);
        if (el) return resolve(el);
        const obs = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) { obs.disconnect(); resolve(element); }
        });
        obs.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => { obs.disconnect(); reject(new Error(`Element not found: ${selector}`)); }, timeout);
    });

    function htmlToMarkdown(element) {
        if (!element) return '';
        
        // Visibility Check
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return '';
        }

        let markdown = '';
        const root = element.shadowRoot || element;
        
        root.childNodes.forEach(node => {
            const tagName = node.nodeName;
            switch (tagName) {
                case '#text': markdown += node.textContent; break;
                case 'P': markdown += `\n${htmlToMarkdown(node)}\n`; break;
                case 'H1': markdown += `\n# ${htmlToMarkdown(node)}\n`; break;
                case 'H2': markdown += `\n## ${htmlToMarkdown(node)}\n`; break;
                case 'H3': markdown += `\n### ${htmlToMarkdown(node)}\n`; break;
                case 'H4': markdown += `\n#### ${htmlToMarkdown(node)}\n`; break;
                case 'H5': markdown += `\n##### ${htmlToMarkdown(node)}\n`; break;
                case 'H6': markdown += `\n###### ${htmlToMarkdown(node)}\n`; break;
                case 'BR': markdown += '\n'; break;
                case 'PRE':
                    const code = node.querySelector('code');
                    // Improve language detection
                    let lang = '';
                    const classList = code ? Array.from(code.classList) : [];
                    const langClass = classList.find(c => c.startsWith('language-'));
                    if (langClass) lang = langClass.replace('language-', '');
                    else if (node.getAttribute('data-language')) lang = node.getAttribute('data-language');
                    
                    markdown += `\n\`\`\`${lang}\n${code?.textContent || node.textContent || ''}\n\`\`\`\n`;
                    break;
                case 'UL': markdown += `\n${Array.from(node.children).map(li => `* ${htmlToMarkdown(li)}`).join('\n')}\n`; break;
                case 'OL': markdown += `\n${Array.from(node.children).map((li, i) => `${i + 1}. ${htmlToMarkdown(li)}`).join('\n')}\n`; break;
                case 'LI': markdown += `${htmlToMarkdown(node)}`; break;
                case 'B': case 'STRONG': markdown += `**${htmlToMarkdown(node)}**`; break;
                case 'I': case 'EM': markdown += `*${htmlToMarkdown(node)}*`; break;
                case 'BLOCKQUOTE': markdown += `\n> ${htmlToMarkdown(node).replace(/\n/g, '\n> ')}\n`; break;
                case 'TABLE':
                    let table = '\n';
                    const rows = Array.from(node.querySelectorAll('tr'));
                    rows.forEach((row, rowIndex) => {
                        const cells = Array.from(row.querySelectorAll('th, td')).map(cell => cell.textContent.trim().replace(/\|/g, '\\|'));
                        table += `| ${cells.join(' | ')} |\n`;
                        if (rowIndex === 0) { table += `| ${cells.map(() => '---').join(' | ')} |\n`; }
                    });
                    markdown += table;
                    break;
                case 'A': {
                    const parentTag = node.parentElement?.tagName || '';
                    const isBlockLink = ['DIV', 'SECTION', 'LI', 'TD', 'TH', 'ARTICLE', 'BROWSE-WEB-ITEM'].includes(parentTag);
                    markdown += `[${node.textContent.trim()}](${node.href})${isBlockLink ? '\n' : ''}`;
                    break;
                }
                case 'STRUCTURED-CONTENT-CONTAINER':
                case 'MESSAGE-CONTENT':
                case 'RESPONSE-ELEMENT':
                    markdown += htmlToMarkdown(node);
                    break;
                case 'DIV':
                case 'SECTION':
                case 'BROWSE-WEB-ITEM':
                case 'DEEP-RESEARCH-SOURCE-LISTS': {
                    const inner = htmlToMarkdown(node);
                    // Only add surrounding newlines if the block renders non-empty text
                    markdown += inner ? `\n${inner}\n` : '';
                    break;
                }
                default: 
                    if (node.childNodes && node.childNodes.length > 0) {
                        markdown += htmlToMarkdown(node);
                    } else {
                        markdown += node.textContent || '';
                    }
            }
        });
        return markdown.replace(/\n{3,}/g, '\n\n').trim();
    }

    async function loadAllMessages() {
        logger('🔄 Scrolling up to load full conversation...');
        let noChangeCount = 0;
        const noChangeThreshold = 4;
        while (noChangeCount < noChangeThreshold) {
            const topMessage = document.querySelector(SELECTORS.firstMessage);
            if (!topMessage) {
                logger('No messages found to scroll to.');
                break;
            }
            const originalTopId = topMessage.textContent;
            topMessage.scrollIntoView({ block: 'start', behavior: 'instant' });
            await new Promise(r => setTimeout(r, 1500));
            const newTopMessage = document.querySelector(SELECTORS.firstMessage);
            const spinnerVisible = !!document.querySelector(SELECTORS.loadingSpinner);
            if (spinnerVisible || (newTopMessage && newTopMessage.textContent !== originalTopId)) {
                noChangeCount = 0;
            } else {
                noChangeCount++;
            }
        }
        logger('✅ Finished loading phase.');
    }

    async function extractCurrentChatText() {
        await loadAllMessages();

        // Give the UI a tiny bit of extra time to settle after the final scroll before capturing the DOM
        await new Promise(r => setTimeout(r, 2000));

        let turns = document.querySelectorAll(SELECTORS.conversationTurn);

        // Fallback for long/complex chats or different UI variations where the normal turn selector fails
        if (!turns || turns.length === 0) {
            logger('Standard conversation turn selector failed, trying alternative strategy...');
            const allResponses = Array.from(document.querySelectorAll(SELECTORS.modelResponseContainer));
            if (allResponses.length > 0) {
                // Synthesize "turns" directly from user-queries and model-responses inside chatWindow
                // Use a broader fallback container just in case it isn't specifically `chatWindow`
                const chatWindow = document.querySelector(SELECTORS.chatWindow) || document.body;
                if (chatWindow) {
                    // Get all top-level children that might be user or model bubbles
                    // Sometimes Gemini UI nests them weirdly. We'll find all query and response tags inside the window in DOM order
                    let elements = Array.from(chatWindow.querySelectorAll(`${SELECTORS.userQueryContainer}, ${SELECTORS.modelResponseContainer}, structured-content-container, research-response, response-container`));

                    // We need to wrap them so our `turn.querySelector(SELECTORS.userQueryContainer)` logic still works below
                    // We'll create temporary wrapper nodes to mimic the conversationTurn structure
                    const fakeTurns = [];
                    for (let el of elements) {
                        const fakeContainer = document.createElement('div');
                        fakeContainer.appendChild(el.cloneNode(true));
                        fakeTurns.push(fakeContainer);
                    }
                    turns = fakeTurns;
                    logger(`Synthesized ${turns.length} pseudo-turns using fallback strategy.`);
                }
            }
        }

        if (!turns || turns.length === 0) {
            // Check if it's an absolutely empty chat window
            const chatWindow = document.querySelector(SELECTORS.chatWindow);
            const immersivePanel = document.querySelector(SELECTORS.immersivePanel);

            if (!immersivePanel && chatWindow && chatWindow.textContent.trim().length === 0) {
                return `[Source: ${window.location.href}]\n\n*This conversation appears to be empty.*`;
            }

            if (!immersivePanel) {
                throw new Error('No conversation turns found and no immersive panel detected.');
            }
        }

        const fullTextList = [];
        // Chip panel sections captured during tab-cycling, keyed by chip title
        const capturedChipSections = {};

        // --- Tab-Cycling Routine (runs FIRST so panel content is ready before turn processing) ---
        async function scrollAndCapture() {
            // 1. Wait for chips to appear
            let chips = [];
            for (let i = 0; i < 10; i++) {
                chips = Array.from(document.querySelectorAll('immersive-entry-chip'));
                if (chips.length > 0) break;
                await new Promise(r => setTimeout(r, 500));
            }
            logger(`Found ${chips.length} immersive chips. Cycling...`);

            for (const chip of chips) {
                chip.scrollIntoView({block: 'center'});
                await new Promise(r => setTimeout(r, 500));

                const trigger = chip.querySelector('button, .container.clickable, [role="button"]');
                const chipName = chip.innerText.split('\n')[0].trim();
                logger(`Clicking chip: ${chipName}`);

                (trigger || chip).click();
                await new Promise(r => setTimeout(r, 3000));

                // Strategy 1: Monaco editor models (for code tabs — e.g. "Jupyter Terminal Utility")
                // Monaco renders code as syntax-highlighted spans; innerText produces garbage with line numbers.
                // The model API gives us the clean, unformatted source code.
                // Guard: only use Monaco if the active panel actually contains a Monaco editor element.
                let captured = null;
                const activePanel = document.querySelector('immersive-panel, .immersive-panel-content, .report-content');
                const hasMonacoEditor = activePanel && !!activePanel.querySelector('.monaco-editor');

                if (hasMonacoEditor && typeof monaco !== 'undefined') {
                    const models = monaco.editor.getModels();
                    if (models.length > 0) {
                        const biggest = models.reduce((a, b) => b.getValue().length > a.getValue().length ? b : a);
                        const code = biggest.getValue().trim();
                        if (code.length > 100) {
                            const uri = biggest.uri.toString();
                            const lang = uri.endsWith('.py') || code.includes('import ') ? 'python' : biggest.getLanguageId() || 'text';
                            captured = `\`\`\`${lang}\n${code}\n\`\`\``;
                            logger(`Captured ${code.length} chars from Monaco model for: ${chipName}`);
                        }
                    }
                }

                // Strategy 2: htmlToMarkdown on the panel (for document/text tabs — e.g. "LLM System Instructions")
                if (!captured && activePanel) {
                    const md = htmlToMarkdown(activePanel);
                    if (md && md.length > 100) {
                        captured = md;
                        logger(`Captured ${md.length} chars via htmlToMarkdown for: ${chipName}`);
                    }
                }

                if (captured && !capturedChipSections[chipName]) {
                    capturedChipSections[chipName] = captured;
                } else if (!captured) {
                    logger('Could not capture panel content for: ' + chipName, 'warn');
                }
            }

            // 2. Scroll Monaco editors
            const monacoScrollers = document.querySelectorAll('.monaco-scrollable-element, .editor-scrollable');
            for (const scroller of Array.from(monacoScrollers)) {
                let current = 0, lastScrollTop = -1;
                const max = scroller.scrollHeight;
                const startTime = Date.now();
                while (current < max && (Date.now() - startTime < 15000)) {
                    current += 350;
                    scroller.scrollTop = current;
                    if (scroller.scrollTop === lastScrollTop) break;
                    lastScrollTop = scroller.scrollTop;
                    await new Promise(r => setTimeout(r, 200));
                }
            }
        }
        await scrollAndCapture();

        // 1. Process Standard Chat Turns
        for (let i = 0; i < turns.length; i++) {
            const turn = turns[i];
            let turnText = '';

            try {
                // User part
                const userQueryElement = turn.querySelector(SELECTORS.userQueryContainer);
                if (userQueryElement) {
                    const textEl = userQueryElement.querySelector(SELECTORS.userQueryText);
                    const imgEl = userQueryElement.querySelector(SELECTORS.userQueryImage);
                    let userContent = '**User:**\n';
                    if (textEl) userContent += `${textEl.textContent.trim()}\n\n`;
                    if (imgEl) userContent += `![User Image](${imgEl.src})\n\n`;
                    turnText += userContent;
                }

                // Gemini part
                const modelResponseElements = Array.from(
                    turn.querySelectorAll(`${SELECTORS.modelResponseContainer}, structured-content-container, research-response, response-container`)
                );

                for (const modelResponseElement of modelResponseElements) {
                    if (modelResponseElement.dataset.processedByExporter) continue;
                    modelResponseElement.dataset.processedByExporter = 'true';

                    let geminiContent = '**Gemini:**\n';

                    // Deep Research / Thoughts
                    const deepResearchEl = modelResponseElement.querySelector(SELECTORS.deepResearchContainer);
                    if (deepResearchEl && !deepResearchEl.dataset.processedByExporter) {
                        const innerContent = deepResearchEl.querySelector(SELECTORS.deepResearchContent) || deepResearchEl;
                        geminiContent += `\n> **[Thoughts / Deep Research]**\n> ${innerContent.textContent.trim().replace(/\n/g, '\n> ')}\n\n`;
                        deepResearchEl.dataset.processedByExporter = 'true';
                    }

                    // Tool Code Output
                    const toolCodeEl = modelResponseElement.querySelector(SELECTORS.toolCodeContainer);
                    if (toolCodeEl && !toolCodeEl.dataset.processedByExporter) {
                        const codeInner = toolCodeEl.querySelector(SELECTORS.toolCodeContent);
                        if (codeInner) {
                            geminiContent += `\n**[Tool Code Output]**\n\`\`\`\n${codeInner.textContent.trim()}\n\`\`\`\n\n`;
                        }
                        toolCodeEl.dataset.processedByExporter = 'true';
                    }

                    // Main Markdown — skip any content inside immersive-entry-chip
                    const contentContainers = Array.from(
                        modelResponseElement.querySelectorAll(`${SELECTORS.modelResponseContent}, .markdown, deep-research-confirmation-widget, .research-steps`)
                    ).filter(el => !el.closest('immersive-entry-chip'));

                    let contentFoundInThisResponse = false;

                    for (const contentContainer of contentContainers) {
                        if (contentContainer.dataset.processedByExporter) continue;

                        const style = window.getComputedStyle(contentContainer);
                        if (style.display === 'none' || style.visibility === 'hidden') continue;

                        let parent = contentContainer.parentElement;
                        let isNested = false;
                        while (parent && parent !== modelResponseElement) {
                            if (parent.matches(`${SELECTORS.modelResponseContent}, .markdown`)) {
                                isNested = true; break;
                            }
                            parent = parent.parentElement;
                        }
                        if (isNested) continue;

                        contentContainer.dataset.processedByExporter = 'true';
                        contentFoundInThisResponse = true;

                        if (contentContainer.tagName === 'DEEP-RESEARCH-CONFIRMATION-WIDGET' || contentContainer.classList.contains('research-steps')) {
                            const title = contentContainer.querySelector('.gds-title-m, .gds-title-s')?.textContent.trim() || 'Research Status';
                            const steps = contentContainer.querySelectorAll('.research-step');
                            if (steps.length > 0) {
                                geminiContent += `\n### ${title}\n\n`;
                                steps.forEach((step, idx) => {
                                    const sTitle = step.querySelector('.research-step-title')?.textContent.trim() || '';
                                    const sDesc = step.querySelector('.research-step-description')?.textContent.trim() || '';
                                    geminiContent += `${idx + 1}. **${sTitle}**: ${sDesc}\n`;
                                });
                            } else {
                                geminiContent += `\n> **[${title}]**\n> ${contentContainer.innerText.trim().replace(/\n/g, '\n> ')}\n\n`;
                            }
                        } else {
                            const md = htmlToMarkdown(contentContainer);
                            if (md && md.length > 5) geminiContent += md + '\n\n';
                        }
                    }

                    // Fallback: strip chip elements before using innerText
                    if (!contentFoundInThisResponse) {
                        modelResponseElement.querySelectorAll('immersive-entry-chip').forEach(c => c.remove());
                        const fallbackText = modelResponseElement.innerText.trim();
                        if (fallbackText) geminiContent += fallbackText + '\n\n';
                    }

                    turnText += geminiContent + '\n\n';
                }
                fullTextList.push(turnText);
            } catch (innerError) {
                logger(`Error parsing message index ${i}: ${innerError.message}`, 'error');
            }
        }

        // 2. Append chip panel sections as clean titled Markdown sections
        for (const [title, md] of Object.entries(capturedChipSections)) {
            const alreadyPresent = fullTextList.some(t => t.includes(md.substring(0, 80)));
            if (!alreadyPresent) {
                fullTextList.push(`\n---\n\n## [Attached: ${title}]\n\n${md}`);
            }
        }

        // 3. Monaco editor memory fallback for any virtualized code not yet captured
        if (typeof monaco !== 'undefined') {
            const models = monaco.editor.getModels();
            for (const m of models) {
                const val = m.getValue().trim();
                if (val.length > 200) {
                    const alreadyCaptured = fullTextList.some(t => t.includes(val.substring(0, 80)));
                    if (!alreadyCaptured) {
                        const lang = val.includes('import ') ? 'python' : 'text';
                        fullTextList.push(`\n---\n\n## [Monaco Editor Content]\n\n\`\`\`${lang}\n${val}\n\`\`\``);
                    }
                }
            }
        }

        return `[Source: ${window.location.href}]\n\n` + fullTextList.join('\n\n---\n\n');
    }
    function getSelectedChats() {
        const checkboxes = document.querySelectorAll('.gemini-export-checkbox:checked');
        const map = new Map();
        checkboxes.forEach(cb => {
            const id = cb.dataset.chatId;
            map.set(id, {
                id: id,
                url: cb.dataset.chatUrl,
                title: cb.dataset.chatTitle
            });
        });
        return Array.from(map.values());
    }

    // --- Batch Runner Logic ---
    function getSidebarChatLinks() {
        // Find all links in the sidebar
        const links = document.querySelectorAll(SELECTORS.sidebarLinks);
        const map = new Map();
        links.forEach(a => {
            const url = a.href;
            if (url && url.includes('/app/')) {
                // Determine ID from URL
                const match = url.match(/\/app\/([a-zA-Z0-9_-]+)/);
                if (match) {
                    const id = match[1];
                    const title = a.textContent.trim() || id;
                    map.set(id, { id, url, title });
                }
            }
        });
        return Array.from(map.values());
    }

    function createZipAndDownload(chats) {
        if (typeof JSZip === 'undefined') {
            showNotification('JSZip library not loaded. Cannot create zip.', 5000);
            return;
        }

        const zip = new JSZip();
        chats.forEach(chat => {
            // sanitize filename to support UTF-8 but remove invalid path chars
            let safeTitle = chat.title.replace(/[\\/:*?"<>|\0-\x1f]/g, '_').replace(/[\s_]+/g, '_').replace(/^_+|_+$/g, '');

            // Truncate overly long titles to avoid OS "File name too long" errors (typically 255 byte limits)
            // A JavaScript string length of 100 characters is usually very safe even with multi-byte UTF-8 emojis.
            if (safeTitle.length > 100) {
                safeTitle = safeTitle.substring(0, 100).replace(/_+$/, '');
            }

            const fileName = `${safeTitle}_${chat.id}.md`;
            zip.file(fileName, chat.content);
        });

        zip.generateAsync({ type: "blob" }).then(function (content) {
            const url = URL.createObjectURL(content);
            const a = document.createElement('a');
            a.href = url;
            a.download = `Gemini_Chats_Export_${Date.now()}.zip`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            showNotification('Download complete! You can close this tab.', 10000);
        });
    }

    async function getAlreadyExportedIds() {
        return new Promise((resolve) => {
            if (typeof GM_xmlhttpRequest === 'undefined') {
                resolve([]);
                return;
            }
            GM_xmlhttpRequest({
                method: 'GET',
                url: 'http://localhost:8893/existing',
                onload: function (response) {
                    if (response.status === 200) {
                        try {
                            const data = JSON.parse(response.responseText);
                            resolve(data.existing_ids || []);
                        } catch (e) {
                            resolve([]);
                        }
                    } else {
                        resolve([]);
                    }
                },
                onerror: () => resolve([]),
                ontimeout: () => resolve([])
            });
        });
    }

    async function sendToLocalServer(chats, showSuccessNotif = true) {
        if (showSuccessNotif) {
            showNotification(`Sending ${chats.length} chat(s) to local Python server...`, 3000);
        }
        return new Promise((resolve) => {
            if (typeof GM_xmlhttpRequest === 'undefined') {
                console.warn("GM_xmlhttpRequest is not defined.");
                resolve(false);
                return;
            }

            GM_xmlhttpRequest({
                method: 'POST',
                url: 'http://localhost:8893/save',
                headers: {
                    'Content-Type': 'application/json'
                },
                data: JSON.stringify({ chats: chats }),
                onload: function (response) {
                    if (response.status >= 200 && response.status < 300) {
                        if (showSuccessNotif) showNotification('Successfully saved to local git repo!', 3000);
                        resolve(true);
                    } else {
                        console.error('Server returned status:', response.status, response.responseText);
                        resolve(false);
                    }
                },
                onerror: function (error) {
                    console.error('Failed to send to local server:', error);
                    resolve(false);
                },
                ontimeout: function () {
                    console.error('Timeout connecting to local server.');
                    resolve(false);
                }
            });
        });
    }

    async function finishBatchExport(fallbackRequired) {
        showNotification('Scraping complete.', 5000);

        // If the server failed at any point during the single-chat pushes, fallback to standard Zip download of everything we stored in IndexedDB
        if (fallbackRequired) {
            showNotification('Server failed during process. Falling back to ZIP download of all scraped chats...', 5000);
            const allChats = await getAllChats();
            createZipAndDownload(allChats);
        } else {
            showNotification('All chats successfully synced to local Git repo!', 5000);
        }

        clearState();
        await clearChats();

        resetExportButton();
    }

    async function startBatchExport(chats) {
        await clearChats(); // Start fresh

        if (chats.length === 0) {
            showNotification('No chats selected. Please select chats to export.', 5000);
            resetExportButton();
            return;
        }

        // We no longer filter out existing chats here because we unchecked them in the UI. 
        // If a user explicitly checked an already-exported chat, it means they want to force a re-export.
        const chatsToExport = chats;

        const confirmed = confirm(`This will export ${chatsToExport.length} chat(s).\n\nIf you have older chats, please scroll down the sidebar to load them before clicking OK. Proceed?`);
        if (!confirmed) {
            resetExportButton();
            return;
        }

        const state = {
            isExporting: true,
            queue: chatsToExport,
            current: chatsToExport[0],
            currentIndex: 0,
            total: chatsToExport.length,
            serverFailed: false // Track if the server has failed so we can fallback to zip at the end
        };

        saveState(state);
        showNotification(`Starting batch export of ${state.total} chats. Please do not close the tab.`, 5000);

        // Navigate to the first chat
        setTimeout(() => {
            window.location.href = state.current.url;
        }, 1500);
    }

    function resetExportButton() {
        const btn = document.getElementById('gemini-batch-export-btn');
        if (btn) {
            btn.textContent = CONFIG.buttonText.idle;
            btn.disabled = false;
            updateExportButtonText();
        }
    }

    async function processCurrentPage() {
        const state = getState();
        if (!state.isExporting) {
            createExportButton();
            return; // Not in export mode
        }

        showNotification(`Exporting chat ${state.currentIndex + 1} of ${state.total}...`, 0); // persistent

        try {
            // Wait heavily to ensure Gemini finishes rendering its initial DOM on massive chats
            await new Promise(r => setTimeout(r, 4000));

            await waitForElement(SELECTORS.chatWindow, 25000); // give it up to 25s

            const content = await extractCurrentChatText();
            await saveChat(state.current.id, state.current.title, content);
            logger(`Saved chat ${state.current.title} (${state.current.id}) to local database`);

            // Instantly send this one chat to the python server
            if (!state.serverFailed) {
                const singleChatData = [{ id: state.current.id, title: state.current.title, content: content }];
                const serverSuccess = await sendToLocalServer(singleChatData, false); // Don't spam notifications
                if (!serverSuccess) {
                    console.error("Failed to send chat to server. Will keep scraping and fallback to ZIP at the end.");
                    state.serverFailed = true;
                }
            }

            // Move to next
            state.currentIndex++;
            if (state.currentIndex >= state.total) {
                // Done!
                await finishBatchExport(state.serverFailed);
            } else {
                state.current = state.queue[state.currentIndex];
                saveState(state);
                // small delay before navigating
                setTimeout(() => {
                    window.location.href = state.current.url;
                }, 2000);
            }
        } catch (error) {
            logger(`Error scraping chat ${state.current.title}: ` + error.message, 'error');
            showNotification(`Error on chat ${state.current.title}. Continuing...`, 3000);

            const errorContent = `Error extracting this chat: ${error.message}\n\n[Source: ${window.location.href}]`;
            await saveChat(state.current.id, state.current.title, errorContent);

            // Instantly send this one error chat to the python server
            if (!state.serverFailed) {
                const singleChatData = [{ id: state.current.id, title: state.current.title, content: errorContent }];
                const serverSuccess = await sendToLocalServer(singleChatData, false);
                if (!serverSuccess) {
                    state.serverFailed = true;
                }
            }

            // Move to next
            state.currentIndex++;
            if (state.currentIndex >= state.total) {
                await finishBatchExport(state.serverFailed);
            } else {
                state.current = state.queue[state.currentIndex];
                saveState(state);
                setTimeout(() => {
                    window.location.href = state.current.url;
                }, 2000);
            }
        }
    }

    // --- Entry Point ---
    logger('Gemini Batch Exporter script loaded.');
    // Add 'gemini-batch-exporter-injected' class to body to prevent multiple script initializations
    if (document.body.classList.contains('gemini-batch-exporter-injected')) {
        return;
    }
    document.body.classList.add('gemini-batch-exporter-injected');

    // Check if we are currently exporting
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        setTimeout(processCurrentPage, 1000);
    } else {
        window.addEventListener('DOMContentLoaded', () => setTimeout(processCurrentPage, 1000));
    }
})();
