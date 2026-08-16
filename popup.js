const browserApi = typeof chrome !== 'undefined' ? chrome : browser;
const downloadApi = (browserApi && browserApi.downloads)
  || (typeof browser !== 'undefined' ? browser.downloads : undefined)
  || (typeof chrome !== 'undefined' ? chrome.downloads : undefined);

const state = {
  list: [],
  selected: new Set(),
};

const els = {
  statusText: document.getElementById('statusText'),
  searchInput: document.getElementById('searchInput'),
  cookieLabel: document.getElementById('cookieLabel'),
  messageBox: document.getElementById('messageBox'),
  followList: document.getElementById('followList'),
  listWrapper: document.querySelector('.list-wrapper'),
  refreshBtn: document.getElementById('refreshBtn'),
  selectAllBtn: document.getElementById('selectAllBtn'),
  bulkUnfollowBtn: document.getElementById('bulkUnfollowBtn'),
  exportBtn: document.getElementById('exportBtn'),
  exportFormat: document.getElementById('exportFormat'),
  headerCheckbox: document.getElementById('headerCheckbox'),
};

function showMessage(message, isError = false) {
  els.messageBox.textContent = message;
  els.messageBox.classList.toggle('error', isError);
  els.messageBox.classList.remove('hidden');
}

function hideMessage() {
  els.messageBox.classList.add('hidden');
}

function setStatus(text) {
  els.statusText.textContent = text;
}

function getFilteredList() {
  const keyword = (els.searchInput.value || '').trim().toLowerCase();

  if (!keyword) {
    return state.list;
  }

  return state.list.filter((item) => {
    const text = `${item.uname || ''} ${item.mid || ''}`.toLowerCase();
    return text.includes(keyword);
  });
}

async function getLoginStatus() {
  try {
    const data = await callBackground('GET_LOGIN_STATUS');
    return data && data.value ? data.value : '未检测到可用登录态';
  } catch (error) {
    return '未检测到可用登录态';
  }
}

async function renderRows() {
  const scrollTop = els.listWrapper ? els.listWrapper.scrollTop : 0;
  const filteredList = getFilteredList();
  const loginStatus = await getLoginStatus();
  els.cookieLabel.textContent = loginStatus;
  if (!filteredList.length) {
    els.followList.innerHTML = '<tr><td colspan="3" class="empty-state">暂无符合条件的关注用户</td></tr>';
    els.headerCheckbox.checked = false;
    if (els.listWrapper) {
      els.listWrapper.scrollTop = scrollTop;
    }
    return;
  }

  const rows = filteredList.map((item) => {
    const checked = state.selected.has(item.mid) ? 'checked' : '';
    const selectedClass = state.selected.has(item.mid) ? 'selected-row' : '';
    const spaceUrl = `https://space.bilibili.com/${item.mid}`;
    return `
      <tr class="${selectedClass}">
        <td><input type="checkbox" value="${item.mid}" ${checked} /></td>
        <td>
          <div class="user-cell">
            <a href="${spaceUrl}" target="_blank" rel="noopener noreferrer" class="avatar-link" aria-label="打开 ${item.uname} 的 Bilibili 空间">
              <img class="avatar" src="${item.face || 'https://i0.hdslb.com/bfs/face/member/noface.jpg'}" alt="${item.uname}" />
            </a>
            <div class="user-info">
              <a href="${spaceUrl}" target="_blank" rel="noopener noreferrer" class="user-name-link">
                <div class="user-name">${item.uname}</div>
              </a>
              <span class="user-sign">UID: ${item.mid} · ${item.sign || '暂无签名'}</span>
            </div>
          </div>
        </td>
        <td>
          <button class="unfollow-small" data-remove="${item.mid}">取关</button>
        </td>
      </tr>
    `;
  }).join('');

  els.followList.innerHTML = rows;
  const allSelected = filteredList.every((item) => state.selected.has(item.mid));
  els.headerCheckbox.checked = allSelected && filteredList.length > 0;

  if (els.listWrapper) {
    els.listWrapper.scrollTop = scrollTop;
  }

  els.followList.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener('change', (event) => {
      const uid = Number(event.target.value);
      if (event.target.checked) {
        state.selected.add(uid);
      } else {
        state.selected.delete(uid);
      }
      updateHeaderCheckbox();
    });
  });

  els.followList.querySelectorAll('[data-remove]').forEach((button) => {
    button.addEventListener('click', async () => {
      const uid = Number(button.dataset.remove);
      await bulkUnfollow([uid]);
    });
  });
}

function updateHeaderCheckbox() {
  const filteredList = getFilteredList();
  const allSelected = filteredList.length > 0 && filteredList.every((item) => state.selected.has(item.mid));
  els.headerCheckbox.checked = allSelected;
}

async function callBackground(type, payload = {}) {
  return new Promise((resolve, reject) => {
    browserApi.runtime.sendMessage({ type, ...payload }, (response) => {
      if (browserApi.runtime.lastError) {
        reject(new Error(browserApi.runtime.lastError.message));
        return;
      }
      if (!response || !response.ok) {
        reject(new Error(response?.error || '请求失败。'));
        return;
      }
      resolve(response.data || response);
    });
  });
}

async function fetchFollowings() {
  try {
    setStatus('正在拉取关注列表...');
    hideMessage();
    const data = await callBackground('FETCH_FOLLOWINGS');
    state.list = data.list || [];
    state.selected = new Set();
    renderRows();
    setStatus(`${data.total || 0} 个关注用户已加载`);
  } catch (error) {
    setStatus('加载失败');
    showMessage(error.message || '获取关注列表失败。', true);
  }
}

function animateSuccessfulRows(successUids, callback) {
  const rows = [...(els.followList?.querySelectorAll('tr') || [])].filter((row) => {
    const button = row.querySelector('[data-remove]');
    return button && successUids.has(Number(button.dataset.remove));
  });

  if (!rows.length) {
    callback();
    return;
  }

  rows.forEach((row) => row.classList.add('row-removing'));
  window.setTimeout(() => {
    callback();
  }, 180);
}

async function bulkUnfollow(userIds) {
  if (!userIds || !userIds.length) {
    showMessage('请先选择要取关的用户。', true);
    return;
  }

  try {
    setStatus('正在执行批量取关...');
    const results = await callBackground('BATCH_UNFOLLOW', { userIds });
    const failItems = results.filter((item) => !item.success);
    const successItems = results.filter((item) => item.success);
    const successCount = successItems.length;
    const failCount = results.length - successCount;

    if (successItems.length > 0) {
      const removedIds = new Set(successItems.map((item) => Number(item.uid)).filter((id) => Number.isFinite(id)));
      const finishRemoval = () => {
        state.list = state.list.filter((item) => !removedIds.has(Number(item.mid)));
        state.selected = new Set(Array.from(state.selected).filter((id) => !removedIds.has(Number(id))));
        renderRows();
      };

      animateSuccessfulRows(removedIds, finishRemoval);
    }

    if (failItems.length > 0) {
      const detailText = failItems.map((item) => {
        const message = item.message || '未知错误';
        const detail = item.detail ? `\n${item.detail}` : '';
        return `UID ${item.uid}: ${message}${detail}`;
      }).join('\n\n');
      showMessage(`处理完成：成功 ${successCount}，失败 ${failCount}。\n\n${detailText}`, true);
    } else {
      showMessage(`处理完成：成功 ${successCount}，失败 ${failCount}。`);
    }

    if (successCount > 0) {
      setStatus(`已处理 ${successCount} 个用户`);
    } else {
      setStatus('批量取关完成');
    }
  } catch (error) {
    showMessage(error.message || '批量取关失败。', true);
  }
}

function attachEvents() {
  els.refreshBtn.addEventListener('click', fetchFollowings);

  els.searchInput.addEventListener('input', () => {
    renderRows();
  });

  els.selectAllBtn.addEventListener('click', () => {
    const filteredList = getFilteredList();
    const shouldSelect = filteredList.some((item) => !state.selected.has(item.mid));
    if (shouldSelect) {
      filteredList.forEach((item) => state.selected.add(item.mid));
    } else {
      filteredList.forEach((item) => state.selected.delete(item.mid));
    }
    renderRows();
  });

  els.headerCheckbox.addEventListener('change', (event) => {
    const filteredList = getFilteredList();
    if (event.target.checked) {
      filteredList.forEach((item) => state.selected.add(item.mid));
    } else {
      filteredList.forEach((item) => state.selected.delete(item.mid));
    }
    renderRows();
  });

  els.bulkUnfollowBtn.addEventListener('click', async () => {
    const selectedIds = Array.from(state.selected);
    await bulkUnfollow(selectedIds);
  });

  const escapeCsvCell = (value) => {
    const text = String(value ?? '');
    const escaped = text.replace(/"/g, '""');
    return `"${escaped}"`;
  };

  const buildCsvText = (rows) => {
    const header = ['uid', 'uname', 'face', 'sign'];
    const lines = [
      header.map(escapeCsvCell).join(','),
      ...rows.map((row) => [
        row.uid,
        row.uname,
        row.face,
        row.sign,
      ].map(escapeCsvCell).join(',')),
    ];
    return `\uFEFF${lines.join('\n')}`;
  };

  const getExportFileName = (format) => {
    const baseName = 'bilibili_followed_users';

    if (format === 'json') {
      return `${baseName}.json`;
    }

    return `${baseName}.csv`;
  };

  const getExportMimeType = (format) => {
    if (format === 'json') {
      return 'application/json;charset=utf-8';
    }

    return 'text/csv;charset=utf-8';
  };

  const triggerDownload = (content, fileName, mimeType) => {
    try {
      const bytes = new TextEncoder().encode(content);
      const blob = new Blob([bytes], { type: mimeType });
      const url = URL.createObjectURL(blob);

      if (downloadApi && typeof downloadApi.download === 'function') {
        const result = downloadApi.download({
          url,
          filename: fileName,
          saveAs: true,
          conflictAction: 'overwrite',
        });

        if (result !== false) {
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          return;
        }
      }

      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);

      try {
        link.click();
      } catch (error) {
        // Safari 扩展页对 a.click 的兼容性有限，但这不应直接报错中断导出流程。
      }

      setTimeout(() => {
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }, 1500);
    } catch (error) {
      throw error;
    }
  };

  els.exportBtn.addEventListener('click', () => {
    const selectedIds = new Set(Array.from(state.selected).map((id) => Number(id)));
    const exportRows = state.list
      .filter((item) => selectedIds.has(Number(item.mid)))
      .map((item) => ({
        uid: item.mid,
        uname: item.uname,
        face: item.face,
        sign: item.sign,
      }));

    if (!exportRows.length) {
      showMessage('请先选择要导出的用户。', true);
      return;
    }

    const format = els.exportFormat.value;

    try {
      if (format === 'json') {
        const jsonText = JSON.stringify(exportRows, null, 2);
        const fileName = getExportFileName(format);
        triggerDownload(jsonText, fileName, getExportMimeType(format));
        showMessage('已开始下载已选用户的 JSON 文件。');
        return;
      }

      const csvText = buildCsvText(exportRows);
      const fileName = getExportFileName(format);

      triggerDownload(csvText, fileName, getExportMimeType(format));
      showMessage(format === 'excel' ? '已开始下载已选用户的 Excel 兼容 CSV 文件。' : '已开始下载已选用户的 CSV 文件。');
    } catch (error) {
      showMessage('导出失败：' + (error?.message || '未知错误'), true);
    }
  });
}

attachEvents();
fetchFollowings();
