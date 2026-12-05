'use strict';

const PEER_PREFIX = 'quizarena-v1-';
const SHAPES = ['▲', '◆', '●', '■'];

const $ = sel => document.querySelector(sel);

function showToast(message, type = 'info') {
  if (typeof Toastify === 'function') {
    const colors = { success: '#26890c', error: '#e21b3c', info: '#333' };
    Toastify({
      text: String(message),
      duration: 2600,
      gravity: 'top',
      position: 'center',
      close: true,
      stopOnFocus: true,
      style: { background: colors[type] || colors.info, borderRadius: '8px', fontWeight: '700' },
    }).showToast();
    return;
  }
  let node = document.getElementById('qa-toast-fallback');
  if (!node) {
    node = document.createElement('div');
    node.id = 'qa-toast-fallback';
    node.setAttribute('role', 'status');
    node.style.cssText = 'position:fixed;z-index:9999;left:50%;top:16px;transform:translateX(-50%);background:#222;color:#fff;padding:12px 18px;border-radius:8px;font:700 14px system-ui;box-shadow:0 4px 16px #0005;max-width:90vw;text-align:center';
    document.body.appendChild(node);
  }
  node.textContent = String(message);
  node.hidden = false;
  clearTimeout(node._hideTimer);
  node._hideTimer = setTimeout(() => { node.hidden = true; }, 2600);
}

async function copyText(value) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(String(value));
      return true;
    }
  } catch (e) {}
  try {
    const field = document.createElement('textarea');
    field.value = String(value);
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;opacity:0;left:-9999px';
    document.body.appendChild(field);
    field.select();
    const ok = document.execCommand('copy');
    field.remove();
    return ok;
  } catch (e) {
    return false;
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function showView(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === id));
  window.scrollTo(0, 0);
}

function showSub(root, id) {
  document.querySelectorAll(`#${root} > div`).forEach(v => v.classList.toggle('active', v.id === id));
  window.scrollTo(0, 0);
}

function ordinal(n) {
  return `ke-${n}`;
}

function joinUrl(pin) {
  return location.origin + location.pathname + '#join/' + pin;
}
