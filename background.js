const browserApi = typeof chrome !== 'undefined' ? chrome : browser;
const actionApi = browserApi.action || browserApi.browserAction;

function isBilibiliPageUrl(url) {
  if (!url) {
    return false;
  }

  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    return hostname === 'bilibili.com'
      || hostname.endsWith('.bilibili.com')
      || hostname === 'space.bilibili.com'
      || hostname === 'www.bilibili.com'
      || hostname === 'm.bilibili.com'
      || hostname === 'live.bilibili.com';
  } catch (error) {
    return false;
  }
}

function syncActionStateForTab(tabId, url) {
  if (!actionApi || typeof actionApi.disable !== 'function' || typeof actionApi.enable !== 'function') {
    return;
  }

  const shouldEnable = isBilibiliPageUrl(url);

  if (shouldEnable) {
    try {
      actionApi.enable(tabId);
    } catch (error) {
      // 忽略 Safari 兼容层的启用异常
    }
    return;
  }

  try {
    actionApi.disable(tabId);
  } catch (error) {
    // 忽略 Safari 兼容层的禁用异常
  }
}

async function refreshActionForCurrentTab(tabId) {
  if (!tabId || !browserApi.tabs || typeof browserApi.tabs.get !== 'function') {
    return;
  }

  try {
    const tab = await browserApi.tabs.get(tabId);
    syncActionStateForTab(tabId, tab && tab.url ? tab.url : '');
  } catch (error) {
    syncActionStateForTab(tabId, '');
  }
}

browserApi.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  const nextUrl = changeInfo && changeInfo.url ? changeInfo.url : (tab && tab.url ? tab.url : '');
  syncActionStateForTab(tabId, nextUrl);
});

browserApi.tabs?.onActivated?.addListener(({ tabId }) => {
  refreshActionForCurrentTab(tabId);
});

browserApi.tabs?.query?.({ active: true, currentWindow: true }, (tabs) => {
  if (!tabs || !tabs.length) {
    return;
  }

  const activeTab = tabs[0];
  syncActionStateForTab(activeTab.id, activeTab.url || '');
});

const NAV_API = 'https://api.bilibili.com/x/web-interface/nav';
const FOLLOWINGS_API = 'https://api.bilibili.com/x/relation/followings';
const MODIFY_RELATION_API = 'https://api.bilibili.com/x/relation/modify';
const RELATION_REQUEST_INTERVAL_MS = 1000;

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function requestJson(url, options = {}) {

  const response = await fetch(url, {
    credentials: 'include',
    ...options,
  });

  const text = await response.text();
  if (!text) {
    throw new Error('Bilibili API 返回空响应。');
  }

  const trimmed = text.trim();
  if (trimmed.startsWith('<!DOCTYPE html') || trimmed.startsWith('<html') || trimmed.startsWith('<!doctype')) {
    if (trimmed.includes('登录') || trimmed.includes('login') || trimmed.includes('Access-Control-Allow-Origin')) {
      throw new Error('登录状态失效或 Safari 扩展未携带 Bilibili 登录 Cookie，建议重新登录后再试。');
    }
    throw new Error(`Bilibili API 返回了非 JSON 页面内容，可能被防滥用或跨域拦截。${trimmed.slice(0, 120)}`);
  }

  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Bilibili API 返回了非 JSON 内容: ${trimmed.slice(0, 180)}`);
  }
}

async function getCurrentUser() {
  const payload = await requestJson(NAV_API, {
    headers: {
      Referer: 'https://www.bilibili.com/',
      Origin: 'https://www.bilibili.com',
    },
  });

  if (!payload || payload.code !== 0 || !payload.data || !payload.data.mid) {
    throw new Error('未登录或 Bilibili 登录状态已失效，请先登录后重试。');
  }

  return {
    mid: payload.data.mid,
    name: payload.data.uname || '当前用户',
  };
}

async function readActiveTabAuthInfo(tabId) {
  if (!tabId) {
    return null;
  }

  const results = await browserApi.scripting.executeScript({
    target: { tabId },
    func: () => {
      const cookies = Object.fromEntries(
        document.cookie
          ? document.cookie.split('; ').map((item) => {
              const idx = item.indexOf('=');
              const key = idx >= 0 ? item.slice(0, idx) : item;
              const value = idx >= 0 ? item.slice(idx + 1) : '';
              return [key, value];
            })
          : []
      );

      return {
        csrf: cookies.bili_jct || '',
        sessionCookie: ['SESSDATA', 'bili_jct', 'DedeUserID']
          .filter((name) => !!cookies[name])
          .map((name) => `${name}=${cookies[name]}`)
          .join('; '),
      };
    },
  }).catch(() => []);

  if (!results || !results[0]) {
    return null;
  }

  return results[0].result || null;
}

async function performRelationRequest(uid, action, authInfo) {
  const { csrf, sessionCookie } = authInfo || {};

  if (!csrf || !sessionCookie) {
    return {
      success: false,
      uid,
      message: '当前页面未检测到 Bilibili 登录 Cookie。',
    };
  }

  const requestBody = new URLSearchParams({
    fid: String(uid),
    act: String(action),
    csrf,
  }).toString();

  const requestDetails = {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    },
    body: requestBody,
  };

  try {
    let result = null;

    if (browserApi.tabs && typeof browserApi.tabs.sendMessage === 'function') {
      result = await browserApi.tabs.sendMessage(authInfo.tabId, {
        type: 'BILIBILI_PAGE_FETCH',
        url: 'https://api.bilibili.com/x/relation/modify',
        options: requestDetails,
      });
    }

    if (!result && browserApi.scripting && typeof browserApi.scripting.executeScript === 'function') {
      const executeResult = await browserApi.scripting.executeScript({
        target: { tabId: authInfo.tabId },
        func: async (requestConfig) => {
          try {
            const res = await fetch('https://api.bilibili.com/x/relation/modify', requestConfig);
            const text = await res.text();
            return {
              code: res.status,
              message: 'page_fetch_result',
              detail: `status=${res.status}; statusText=${res.statusText || 'n/a'}; content-type=${res.headers.get('content-type') || 'n/a'}; body=${text.slice(0, 500)}`,
              rawBody: text,
            };
          } catch (error) {
            return {
              code: 0,
              message: error?.message || 'fetch failed',
              detail: `fetch error=${error?.message || 'unknown'}; stack=${String(error?.stack || '').slice(0, 300)}`,
              rawBody: '',
            };
          }
        },
        args: [requestDetails],
      });
      result = executeResult && executeResult[0] ? executeResult[0].result : null;
    }

    if (!result) {
      return {
        success: false,
        uid,
        message: '页面请求没有返回结果。',
      };
    }

    if (result.ok === false) {
      return {
        success: false,
        uid,
        message: result.message || (action === 1 ? '关注失败。' : '取关失败。'),
        detail: result.detail || '无返回详情',
      };
    }

    if (result.code >= 200 && result.code < 300 && result.rawBody) {
      try {
        const payload = JSON.parse(result.rawBody);
        if (!payload || payload.code !== 0) {
          return {
            success: false,
            uid,
            message: payload?.code === -352
              ? '请求触发 Bilibili 风控（-352），已停止本批次操作，请稍后再试。'
              : (payload?.message || (action === 1 ? '关注失败。' : '取关失败。')),
            stopBatch: payload?.code === -352,
            detail: result.detail,
          };
        }
        return {
          success: true,
          uid,
          message: action === 1 ? '已关注' : '已取关',
          detail: result.detail,
        };
      } catch (error) {
        return {
          success: false,
          uid,
          message: 'Bilibili API 返回了非 JSON 内容。',
          detail: result.detail,
        };
      }
    }

    return {
      success: false,
      uid,
      message: result.message || (action === 1 ? '关注失败。' : '取关失败。'),
      detail: result.detail || '无返回详情',
    };
  } catch (error) {
    return {
      success: false,
      uid,
      message: error?.message || (action === 1 ? '关注失败。' : '取关失败。'),
      detail: `fetch error=${error?.message || 'unknown'}; stack=${String(error?.stack || '').slice(0, 300)}`,
    };
  }
}

async function fetchFollowings() {
  const user = await getCurrentUser();
  let page = 1;
  let allFollowings = [];
  const pageSize = 50;

  while (page <= 50) {
    const url = `${FOLLOWINGS_API}?vmid=${user.mid}&pn=${page}&ps=${pageSize}&order_type=attention`;
    const payload = await requestJson(url, {
      headers: {
        Referer: 'https://space.bilibili.com/',
        Origin: 'https://space.bilibili.com',
      },
    });

    if (!payload || payload.code !== 0) {
      throw new Error(payload?.message || '获取关注列表失败。');
    }

    const list = Array.isArray(payload.data?.list) ? payload.data.list : [];
    allFollowings = allFollowings.concat(
      list.map((item) => ({
        mid: item.mid,
        uname: item.uname,
        face: item.face,
        sign: item.sign || '这个人很懒，什么都没有写。',
        mtime: item.mtime,
      }))
    );

    const total = Number(payload.data?.total || 0);
    if (list.length < pageSize || allFollowings.length >= total) {
      break;
    }

    page += 1;
  }

  return {
    total: allFollowings.length,
    list: allFollowings,
  };
}

async function modifyRelation(uid, action) {
  const tabs = await browserApi.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs && tabs[0] ? tabs[0] : null;

  if (!activeTab || !activeTab.id || !activeTab.url || !/https?:\/\/(.*\.)?bilibili\.com\//.test(activeTab.url)) {
    return {
      success: false,
      uid,
      message: '请先在哔哩哔哩页面中打开该扩展，再执行关注或取关操作。',
    };
  }

  const authInfo = await readActiveTabAuthInfo(activeTab.id);
  if (!authInfo) {
    return {
      success: false,
      uid,
      message: '当前页面未检测到登录态或 Cookie。',
    };
  }

  return performRelationRequest(uid, action, { ...authInfo, tabId: activeTab.id });
}

async function unfollowUser(uid) {
  return modifyRelation(uid, 2);
}

async function followUser(uid) {
  return modifyRelation(uid, 1);
}

async function batchUnfollow(userIds) {
  const results = [];
  for (const [index, uid] of userIds.entries()) {
    if (index > 0) {
      await wait(RELATION_REQUEST_INTERVAL_MS);
    }
    const result = await unfollowUser(uid);
    results.push(result);
    if (result.stopBatch) {
      break;
    }
  }
  return results;
}

async function batchFollow(userIds) {
  const results = [];
  for (const [index, uid] of userIds.entries()) {
    if (index > 0) {
      await wait(RELATION_REQUEST_INTERVAL_MS);
    }
    const result = await followUser(uid);
    results.push(result);
    if (result.stopBatch) {
      break;
    }
  }
  return results;
}

browserApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) {
    return;
  }

  (async () => {
    try {
      switch (message.type) {
        case 'FETCH_FOLLOWINGS': {
          const data = await fetchFollowings();
          sendResponse({ ok: true, data });
          return;
        }
        case 'BATCH_UNFOLLOW': {
          const data = await batchUnfollow(message.userIds || []);
          sendResponse({ ok: true, data });
          return;
        }
        case 'BATCH_FOLLOW': {
          const data = await batchFollow(message.userIds || []);
          sendResponse({ ok: true, data });
          return;
        }
        case 'GET_LOGIN_STATUS': {
          try {
            const user = await getCurrentUser();
            sendResponse({ ok: true, data: { value: `已通过 Bilibili 登录态校验（UID: ${user.mid}）` } });
          } catch (error) {
            sendResponse({ ok: true, data: { value: '未检测到可用登录态' } });
          }
          return;
        }
        default:
          sendResponse({ ok: false, error: '不支持的消息类型。' });
      }
    } catch (error) {
      sendResponse({ ok: false, error: error.message || '未知错误。' });
    }
  })();

  return true;
});
