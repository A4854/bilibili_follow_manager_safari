(function (global) {
  const DEBUG = {
    enabled: false,
    includeRawBody: false,
    maxBodyLength: 250,
  };

  function safeText(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
  }

  function formatFailureItem(item) {
    if (!item) {
      return '未知错误';
    }

    const message = safeText(item.message || '未知错误');
    const detail = safeText(item.detail || '');

    if (!DEBUG.enabled) {
      return `UID ${item.uid}: ${message}`;
    }

    if (!detail) {
      return `UID ${item.uid}: ${message}`;
    }

    const bodyLine = detail.length > DEBUG.maxBodyLength
      ? `${detail.slice(0, DEBUG.maxBodyLength)}...`
      : detail;

    return `UID ${item.uid}: ${message}\n${bodyLine}`;
  }

  function formatFailureSummary(failItems) {
    if (!DEBUG.enabled || !Array.isArray(failItems) || failItems.length === 0) {
      return '';
    }

    return failItems
      .map((item) => formatFailureItem(item))
      .join('\n\n');
  }

  global.BilibiliDebug = {
    DEBUG,
    formatFailureItem,
    formatFailureSummary,
  };
})(window);
