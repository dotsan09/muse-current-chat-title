// ==UserScript==
// @name         Muse 現在のチャット名を表示
// @namespace    https://github.com/dotsan09/muse-current-chat-title
// @version      1.1.7
// @description  Muse Web版で、現在のチャット名をブラウザタブと入力欄の真上に常時表示します。
// @match        https://muse.ai/*
// @match        https://*.muse.ai/*
// @updateURL    https://raw.githubusercontent.com/dotsan09/muse-current-chat-title/main/muse-current-chat-title.meta.js
// @downloadURL  https://raw.githubusercontent.com/dotsan09/muse-current-chat-title/main/muse-current-chat-title.user.js
// @supportURL   https://github.com/dotsan09/muse-current-chat-title/issues
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  // スペースなどの埋め込みフレーム内では表示しない。
  if (window.top !== window.self) return;

  const ASSISTANT_NAME = 'Muse';
  const OVERLAY_ID = 'muse-current-chat-title-overlay';
  // v1.0.2: 誤検出した名前がURL対応表に焼き付いていたため、保存キーを切り替えて捨てる。
  const STORAGE_KEY = 'muse-current-chat-title-map-v3';
  // 以前の非表示状態を引き継がないよう、保存キーを切り替えて表示に戻す。
  const TOGGLE_KEY = 'muse-current-chat-title-overlay-visible-v2';
  const IGNORE_TEXTS = new Set([
    'サイドチャット',
    'チャット',
    'フィード',
    'アイデア',
    '目標',
    'ライブラリ',
    '検索',
    '+',
    '＋',
  ]);

  let currentTitle = '';
  let lastUrlId = '';
  const storage = {
    get(key) {
      try { return localStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
      try { localStorage.setItem(key, value); } catch { /* 保存できない環境では無視 */ }
    },
  };
  let overlayVisible = storage.get(TOGGLE_KEY) !== '0';

  function cleanText(value) {
    if (!value) return '';
    const lines = String(value)
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    return (lines[0] || '').replace(/\s+/g, ' ').trim();
  }

  function isUsableTitle(text) {
    return Boolean(text) && text.length <= 100 && !IGNORE_TEXTS.has(text);
  }

  function loadMap() {
    try {
      return JSON.parse(storage.get(STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveMap(map) {
    try {
      storage.set(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // localStorage が使えない環境では、その場の検出だけを使う。
    }
  }

  function idFromUrl(url) {
    try {
      const parsed = new URL(url, location.href);
      const parts = parsed.pathname.split('/').filter(Boolean);
      return parts.length ? decodeURIComponent(parts[parts.length - 1]) : '';
    } catch {
      return '';
    }
  }

  function navigationRoots() {
    const roots = [
      ...document.querySelectorAll('aside, nav, [role="navigation"], [role="complementary"]'),
    ];
    return roots.length ? roots : [document.body];
  }

  function learnTitlesFromLinks() {
    const map = loadMap();
    let changed = false;

    for (const root of navigationRoots()) {
      for (const link of root.querySelectorAll('a[href]')) {
        const title = cleanText(link.innerText || link.textContent);
        const id = idFromUrl(link.href);
        if (!isUsableTitle(title) || !isChatId(id)) continue;
        if (map[id] !== title) {
          map[id] = title;
          changed = true;
        }
      }
    }

    if (changed) saveMap(map);
    return map;
  }

  function isChatId(id) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || '');
  }

  // 左上ヘッダーが「チャット」だけならメインチャット。
  function headerShowsMainChat() {
    for (const element of document.querySelectorAll('body *')) {
      if (element.children.length > 2) continue;
      const rect = element.getBoundingClientRect();
      if (rect.top < 0 || rect.top > 72 || rect.left < 24 || rect.left > 300) continue;
      if (rect.width < 24 || rect.width > 340 || rect.height < 14 || rect.height > 48) continue;
      if (!isVisible(element)) continue;
      if (cleanText(element.innerText || element.textContent) === 'チャット') return true;
    }
    return false;
  }

  function isMainChatPath() {
    return /^\/(chat)?\/?$/.test(location.pathname);
  }

  function titleFromCurrentUrl(map) {
    const id = idFromUrl(location.href);
    if (id && map[id]) return map[id];

    // メインチャットは URL にチャットIDが入らないことがある。
    if (isMainChatPath()) return 'メインチャット';
    return '';
  }

  function knownTitles(map) {
    return new Set(Object.values(map).filter(isUsableTitle));
  }

  // サイドバーのリンクのうち、今のURLのチャットIDと一致するものが一番確実。
  function titleFromCurrentLink() {
    const id = idFromUrl(location.href);
    if (!id) return '';
    for (const root of navigationRoots()) {
      for (const link of root.querySelectorAll('a[href]')) {
        if (idFromUrl(link.href) !== id) continue;
        const title = cleanText(link.innerText || link.textContent);
        if (isUsableTitle(title)) return title;
      }
    }
    return '';
  }

  // 左上のヘッダー（≡ の隣）に出ている今のチャット名を読む。
  // サイドバーで知っている名前と一致するものを優先し、誤検出を避ける。
  function titleFromHeader(map) {
    const known = knownTitles(map);
    const candidates = [];
    for (const element of document.querySelectorAll('body *')) {
      if (element.id === OVERLAY_ID || element.children.length > 2) continue;
      const rect = element.getBoundingClientRect();
      if (rect.top < 0 || rect.top > 72 || rect.left < 24 || rect.left > 300) continue;
      if (rect.width < 24 || rect.width > 340 || rect.height < 14 || rect.height > 48) continue;
      if (!isVisible(element)) continue;
      const title = cleanText(element.innerText || element.textContent);
      if (!isUsableTitle(title) || title === ASSISTANT_NAME || title === 'Muse') continue;
      if (title.length > 60 || !/[\p{L}\p{N}]/u.test(title)) continue;
      candidates.push({ title, left: rect.left, area: rect.width * rect.height });
    }
    if (!candidates.length) return '';
    const verified = candidates.filter((candidate) => known.has(candidate.title));
    const pool = verified.length ? verified : candidates;
    pool.sort((a, b) => a.left - b.left || a.area - b.area);
    return pool[0].title;
  }

  function titleFromSelectedElement(map) {
    const known = knownTitles(map || {});
    const selectors = [
      '[aria-current="page"]',
      '[aria-current="true"]',
      '[aria-selected="true"]',
      '[data-active="true"]',
      '[data-selected="true"]',
      '[data-state="active"]',
    ].join(',');

    for (const root of navigationRoots()) {
      for (const element of root.querySelectorAll(selectors)) {
        const title = cleanText(element.innerText || element.textContent);
        if (isUsableTitle(title) && (!known.size || known.has(title))) return title;
      }
    }
    return '';
  }


  function isVisible(element) {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
  }

  function selectedScore(element) {
    let score = 0;
    if (element.getAttribute('aria-current')) score += 10;
    if (element.getAttribute('aria-selected') === 'true') score += 10;
    if (element.dataset.active === 'true' || element.dataset.selected === 'true') score += 10;
    if (element.dataset.state === 'active') score += 10;
    if (/(^|[\s_-])(active|selected|current)([\s_-]|$)/i.test(String(element.className))) score += 6;

    const background = getComputedStyle(element).backgroundColor;
    const match = background.match(/rgba?\(([^)]+)\)/);
    if (match) {
      const parts = match[1].split(',').map((part) => Number.parseFloat(part));
      const alpha = parts.length > 3 ? parts[3] : 1;
      if (alpha > 0.05) score += 3;
    }
    return score;
  }

  function chatListCandidates(container) {
    const candidates = [];
    const seen = new Set();

    for (const element of container.querySelectorAll('a, button, [role="button"], [tabindex], div, span')) {
      if (!isVisible(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.left > 520 || rect.width < 80 || rect.height < 24 || rect.height > 72) continue;
      if (element.children.length > 6) continue;

      const title = cleanText(element.innerText || element.textContent);
      if (!isUsableTitle(title)) continue;

      const clickable =
        element.tagName === 'A' ||
        element.tagName === 'BUTTON' ||
        element.getAttribute('role') === 'button' ||
        element.hasAttribute('tabindex') ||
        getComputedStyle(element).cursor === 'pointer';
      if (!clickable) continue;

      const key = `${title}:${Math.round(rect.top / 4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ title, element, score: selectedScore(element), top: rect.top, area: rect.width * rect.height });
    }

    return candidates;
  }

  function titleFromChatList(map) {
    const known = knownTitles(map || {});
    const headings = [...document.querySelectorAll('body *')].filter(
      (element) => element.children.length === 0 && cleanText(element.textContent) === 'サイドチャット' && isVisible(element),
    );

    for (const heading of headings) {
      let container = heading.parentElement;
      for (let depth = 0; container && depth < 10; depth += 1) {
        const candidates = chatListCandidates(container);
        if (candidates.length >= 2) {
          candidates.sort((a, b) => b.score - a.score || a.area - b.area || a.top - b.top);
          window.__museCurrentChatDebug = candidates.map(({ title, score, top }) => ({ title, score, top }));
          // 背景色だけの弱い手がかり（+3）では決めない。プレビュー文を拾う誤検出の元。
          // 既知のチャット名と一致しない候補も採用しない。
          const best = candidates.find(
            (candidate) => candidate.score >= 6 && (!known.size || known.has(candidate.title)),
          );
          if (best) return best.title;
        }
        container = container.parentElement;
      }
    }
    return '';
  }

  function ensureOverlay() {
    let overlay = document.getElementById(OVERLAY_ID);
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.setAttribute('aria-hidden', 'true');
    Object.assign(overlay.style, {
      position: 'fixed',
      zIndex: '2147483647',
      maxWidth: 'min(70vw, 560px)',
      padding: '5px 12px',
      borderRadius: '999px',
      background: 'rgba(20, 20, 20, 0.72)',
      color: '#fff',
      fontSize: '13px',
      lineHeight: '1.4',
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      pointerEvents: 'none',
      boxShadow: '0 2px 10px rgba(0, 0, 0, 0.25)',
      backdropFilter: 'blur(6px)',
    });
    document.documentElement.appendChild(overlay);
    return overlay;
  }


  // 入力欄（グレーの箱）と、その中の「+」ボタンを探す。
  function findComposer() {
    const editables = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')]
      .filter((element) => isVisible(element))
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 200 && rect.bottom > window.innerHeight * 0.5)
      .sort((a, b) => b.rect.bottom - a.rect.bottom || b.rect.width - a.rect.width);
    if (!editables.length) return null;

    const editable = editables[0].element;
    // 角丸の大きい祖先が入力欄の箱。見つからなければ編集要素自体を使う。
    let container = editable;
    let node = editable.parentElement;
    for (let depth = 0; node && depth < 8; depth += 1) {
      const rect = node.getBoundingClientRect();
      const radius = Number.parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0;
      if (rect.width > 400 && rect.height >= 44 && rect.height <= 320 && radius >= 16) {
        container = node;
        break;
      }
      node = node.parentElement;
    }

    const containerRect = container.getBoundingClientRect();
    let plusLeft = null;
    for (const button of container.querySelectorAll('button, [role="button"]')) {
      if (!isVisible(button)) continue;
      const rect = button.getBoundingClientRect();
      if (rect.left > containerRect.left + 96 || rect.width > 64) continue;
      if (plusLeft === null || rect.left < plusLeft) plusLeft = rect.left;
    }
    return { containerRect, plusLeft };
  }

  // 部屋名だけを、「+」の上あたりから、入力欄の上辺にまたがって表示する。
  // 入力欄が複数行に伸びると上辺が上がるので、それに合わせて付いていく。
  function applyPosition(overlay) {
    const composer = findComposer();
    if (composer) {
      const { containerRect, plusLeft } = composer;
      const left = plusLeft !== null ? plusLeft : containerRect.left + 40;
      Object.assign(overlay.style, {
        top: `${Math.round(containerRect.top) - 10}px`,
        bottom: 'auto',
        left: `${Math.round(left)}px`,
        right: 'auto',
        transform: 'translateY(-50%)',
      });
      return true;
    }
    Object.assign(overlay.style, {
      top: 'auto',
      bottom: '92px',
      left: '64px',
      right: 'auto',
      transform: 'none',
    });
    return false;
  }

  function render(title) {
    if (!title) title = 'チャット名を検出中';
    currentTitle = title;

    if (title !== 'チャット名を検出中') {
      const desiredDocumentTitle = `${title} - ${ASSISTANT_NAME}`;
      if (document.title !== desiredDocumentTitle) {
        document.title = desiredDocumentTitle;
      }
    }

    const overlay = ensureOverlay();
    const hasComposer = applyPosition(overlay);
    // 部屋名の横に小さい版表示を添える（自動更新が届いたか一目で分かるように）。
    overlay.textContent = '';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = title;
    const versionSpan = document.createElement('span');
    versionSpan.textContent = 'v1.1.7';
    Object.assign(versionSpan.style, { fontSize: '10px', opacity: '0.65', marginLeft: '6px' });
    overlay.append(nameSpan, versionSpan);
    overlay.title = `自家製 v1.1.7｜${title}`;
    const show = overlayVisible && (hasComposer || title !== 'チャット名を検出中');
    overlay.style.display = show ? 'block' : 'none';
  }

  function update() {
    try {
    const map = learnTitlesFromLinks();
    const urlId = idFromUrl(location.href);
    if (urlId !== lastUrlId) {
      // チャットが切り替わったら、前のチャット名を引きずらない。
      lastUrlId = urlId;
      currentTitle = '';
    }
    if (isMainChatPath() || headerShowsMainChat()) {
      render('メインチャット');
      return;
    }
    // 確度の高い順: ヘッダー表示 → URLと一致するサイドバーリンク → 保存済み対応表
    // → 選択中要素 → チャット一覧の推定。推定結果は対応表に焼き付けない。
    const verifiedTitle = titleFromHeader(map) || titleFromCurrentLink();
    if (verifiedTitle && isChatId(urlId) && map[urlId] !== verifiedTitle) {
      map[urlId] = verifiedTitle;
      saveMap(map);
    }
    const title =
      verifiedTitle ||
      titleFromCurrentUrl(map) ||
      titleFromSelectedElement(map) ||
      titleFromChatList(map) ||
      currentTitle;
    render(title);
    } catch (error) {
      console.error('[Muse current chat title]', error);
      render('');
    }
  }

  let scheduled = false;
  function scheduleUpdate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      update();
    });
  }

  const observer = new MutationObserver(scheduleUpdate);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-current', 'aria-selected', 'data-active', 'data-selected', 'data-state', 'href'],
  });

  // SPA の画面遷移と、アプリ側による document.title の上書きに追随する。
  setInterval(update, 700);
  // 入力欄の伸び縮みに滑らかに付いていくための位置だけの追随。
  setInterval(() => {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay && overlayVisible) applyPosition(overlay);
  }, 120);
  window.addEventListener('popstate', scheduleUpdate);
  window.addEventListener('hashchange', scheduleUpdate);
  window.addEventListener('resize', scheduleUpdate);
  document.addEventListener('input', scheduleUpdate, true);

  // Alt/Option+T で表示だけを切り替える。タブ名はそのまま残る。
  window.addEventListener('keydown', (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyT') {
      event.preventDefault();
      overlayVisible = !overlayVisible;
      storage.set(TOGGLE_KEY, overlayVisible ? '1' : '0');
      update();
    }
  });

  console.log('[Muse current chat title] started v1.1.7');
  render('');
  update();
})();
