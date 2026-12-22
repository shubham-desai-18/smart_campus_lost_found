// Shared helpers for Smart Campus Lost & Found

const CATEGORY_ICONS = {
    Electronics: '📱',
    Documents: '🪪',
    Wallet: '👛',
    Books: '📚',
    Accessories: '🎒',
    Others: '📦'
};

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function categoryIcon(name) {
    return CATEGORY_ICONS[name] || '📦';
}

function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr).slice(0, 10);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function timeAgo(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    const diff = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
    return formatDate(dateStr);
}

function statusLabel(status) {
    const map = {
        OPEN: 'Open',
        MATCHED: 'Matched',
        CLAIM_PENDING: 'Claim Pending',
        RETURNED: 'Returned',
        CLOSED: 'Closed',
        PENDING: 'Pending',
        APPROVED: 'Approved',
        REJECTED: 'Rejected'
    };
    return map[status] || status;
}

function showAlert(el, message, type = 'info') {
    if (!el) return;
    el.className = `alert show alert-${type}`;
    el.textContent = message;
}

function hideAlert(el) {
    if (!el) return;
    el.className = 'alert';
    el.textContent = '';
}

async function apiFetch(url, options = {}) {
    const opts = {
        headers: {
            'Content-Type': 'application/json',
            ...(options.headers || {})
        },
        ...options
    };
    const response = await fetch(url, opts);
    let data = {};
    try {
        data = await response.json();
    } catch (_) {
        data = {};
    }
    if (response.status === 401 && !url.includes('/api/auth/login')) {
        window.location.href = 'login.html';
        throw new Error('Unauthorized');
    }
    if (!response.ok) {
        const err = new Error(data.message || 'Request failed');
        err.status = response.status;
        err.data = data;
        throw err;
    }
    return data;
}

async function requireSession(options = {}) {
    try {
        const data = await apiFetch('/api/auth/me');
        if (!data.user) {
            window.location.href = 'login.html';
            return null;
        }
        if (options.adminOnly && data.user.role !== 'ADMIN') {
            window.location.href = 'dashboard.html';
            return null;
        }
        return data.user;
    } catch (_) {
        window.location.href = 'login.html';
        return null;
    }
}

async function renderNavbar(user, activePage) {
    const navHost = document.getElementById('navbar');
    if (!navHost || !user) return;

    let unreadCount = 0;
    let pendingClaims = 0;
    try {
        const stats = await apiFetch('/api/meta/stats');
        unreadCount = stats.unread_notifications || 0;
        pendingClaims = stats.pending_claims || 0;
    } catch (_) {}

    const badgeTotal = unreadCount + (user.role === 'ADMIN' ? 0 : 0);
    const claimsBadge = (unreadCount > 0 || pendingClaims > 0)
        ? `<span class="nav-badge">${unreadCount + pendingClaims}</span>`
        : '';

    const initial = (user.name || 'U').trim().charAt(0).toUpperCase();
    const roleChip = user.role === 'ADMIN' ? '<span class="role-chip">Admin</span>' : '';

    navHost.innerHTML = `
        <header class="navbar">
            <div class="nav-inner">
                <a class="nav-brand" href="dashboard.html">
                    <span class="brand-icon">🧭</span>
                    <span>Campus Lost &amp; Found</span>
                </a>
                <nav class="nav-links">
                    <a class="nav-link ${activePage === 'dashboard' ? 'active' : ''}" href="dashboard.html">Dashboard</a>
                    <a class="nav-link ${activePage === 'items' ? 'active' : ''}" href="items.html">Browse Items</a>
                    <a class="nav-link ${activePage === 'report' ? 'active' : ''}" href="report.html">Report Item</a>
                    <a class="nav-link ${activePage === 'claims' ? 'active' : ''}" href="claims.html">Claims &amp; Alerts ${claimsBadge}</a>
                    ${user.role === 'ADMIN' ? `<a class="nav-link ${activePage === 'admin' ? 'active' : ''}" href="admin.html">Admin</a>` : ''}
                </nav>
                <div class="nav-right">
                    <div class="user-pill" title="${escapeHtml(user.email)}">
                        <span class="user-avatar">${escapeHtml(initial)}</span>
                        <span class="user-name-text">${escapeHtml(user.name)}</span>
                        ${roleChip}
                    </div>
                    <button class="btn-logout" id="navLogoutBtn" type="button">Logout</button>
                </div>
            </div>
        </header>
    `;

    const logoutBtn = document.getElementById('navLogoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await fetch('/api/auth/logout', { method: 'POST' });
            } finally {
                window.location.href = 'login.html';
            }
        });
    }
}

function renderItemCard(item) {
    const thumb = item.image_url
        ? `<img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}" loading="lazy">`
        : `<span>${categoryIcon(item.category_name)}</span>`;
    const typeClass = item.item_type === 'LOST' ? 'badge-lost' : 'badge-found';
    const statusClass = `badge-${item.status.toLowerCase()}`;

    return `
        <a class="item-card" href="item.html?id=${item.item_id}">
            <div class="item-thumb">
                ${thumb}
                <span class="badge ${typeClass} item-thumb-badge">${escapeHtml(item.item_type)}</span>
                <span class="badge ${statusClass} item-thumb-status">${escapeHtml(statusLabel(item.status))}</span>
            </div>
            <div class="item-body">
                <h3 class="item-title">${escapeHtml(item.title)}</h3>
                <p class="item-desc">${escapeHtml(item.description || 'No additional description provided.')}</p>
                <div class="item-meta">
                    <span>${categoryIcon(item.category_name)} ${escapeHtml(item.category_name)}</span>
                    <span>📍 ${escapeHtml(item.location_name)}</span>
                    <span>📅 ${formatDate(item.event_date)}</span>
                </div>
            </div>
        </a>
    `;
}

function renderCompactItem(item) {
    const thumb = item.image_url
        ? `<img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}">`
        : `${categoryIcon(item.category_name)}`;
    const typeClass = item.item_type === 'LOST' ? 'badge-lost' : 'badge-found';
    const statusClass = `badge-${item.status.toLowerCase()}`;

    return `
        <a class="compact-row" href="item.html?id=${item.item_id}">
            <div class="compact-thumb">${thumb}</div>
            <div class="compact-info">
                <div class="compact-title">${escapeHtml(item.title)}</div>
                <div class="compact-sub">${escapeHtml(item.category_name)} · ${escapeHtml(item.location_name)} · ${formatDate(item.event_date)}</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                <span class="badge ${typeClass}">${escapeHtml(item.item_type)}</span>
                <span class="badge ${statusClass}">${escapeHtml(statusLabel(item.status))}</span>
            </div>
        </a>
    `;
}
