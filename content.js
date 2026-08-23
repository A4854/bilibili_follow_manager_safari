(() => {
  const extensionName = 'Bilibili Follow Manager';
  const browserApi = typeof globalThis.chrome !== 'undefined'
    ? globalThis.chrome
    : (typeof globalThis.browser !== 'undefined' ? globalThis.browser : null);

  if (!browserApi || !browserApi.runtime || !browserApi.runtime.onMessage) {
    console.warn(`${extensionName} content script: browser runtime API unavailable.`);
    return;
  }

  console.log(`${extensionName} content script loaded.`);

  function sendResponseWithError(error, sendResponse) {
    const detail = `fetch error=${error?.message || 'unknown'}; stack=${String(error?.stack || '').slice(0, 300)}`;
    sendResponse({
      ok: false,
      message: error?.message || 'Load failed',
      detail,
      rawBody: '',
      code: 0,
    });
  }

  function buildRequestDetails(requestConfig) {
    const safeHeaders = {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    };

    return {
      ...requestConfig,
      credentials: 'include',
      headers: safeHeaders,
    };
  }

  browserApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'BILIBILI_PAGE_FETCH') {
      return false;
    }

    (async () => {
      try {
        const response = await fetch(message.url, message.options);
        const text = await response.text();
        sendResponse({
          ok: true,
          code: response.status,
          message: 'page_fetch_result',
          detail: `status=${response.status}; statusText=${response.statusText || 'n/a'}; content-type=${response.headers.get('content-type') || 'n/a'}; body=${text.slice(0, 500)}`,
          rawBody: text,
        });
      } catch (error) {
        sendResponseWithError(error, sendResponse);
      }
    })();

    return true;
  });
})();
