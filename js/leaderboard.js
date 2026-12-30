const LEADERBOARD_KEY = 'leaderboard';
const MAX_ENTRIES = 10;

const getLeaderboard = () => {
	try {
		const stored = JSON.parse(localStorage.getItem(LEADERBOARD_KEY) ?? '[]');
		return Array.isArray(stored) ? stored : [];
	} catch {
		return [];
	}
};

const saveLeaderboardEntry = (entry) => {
	const entries = getLeaderboard();
	entries.push(entry);
	entries.sort((a, b) => b.score - a.score);
	localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
};

const clearLeaderboard = () => {
	localStorage.removeItem(LEADERBOARD_KEY);
};

const TYPE_LABELS = {
	artist: 'Künstler',
	year: 'Jahr'
};

const typeLabel = (type) => TYPE_LABELS[type] ?? type;

const escapeHtml = (text) => {
	const div = document.createElement('div');
	div.textContent = text;
	return div.innerHTML;
};

const formatDate = (iso) => {
	try {
		return new Date(iso).toLocaleDateString('de-DE');
	} catch {
		return '–';
	}
};

const renderLeaderboard = () => {
	const container = document.getElementById('leaderboard-list');
	const emptyEl = document.getElementById('leaderboard-empty');
	const modeLabel = document.getElementById('leaderboard-mode-label');
	if (!container) return;

	const params = new URLSearchParams(window.location.search);
	const filterType = params.get('type');

	if (modeLabel) {
		modeLabel.textContent = filterType === 'artist' ? 'Künstler' : 'Jahr';
	}

	let entries = getLeaderboard();
	if (filterType) {
		entries = entries.filter((entry) => entry.type === filterType);
	}

	entries = entries.slice(0, MAX_ENTRIES);

	container.replaceChildren();

	if (entries.length === 0) {
		if (emptyEl) emptyEl.hidden = false;
		document.querySelector('.leaderboard-header')?.classList.add('hidden');
		return;
	}

	if (emptyEl) emptyEl.hidden = true;
	document.querySelector('.leaderboard-header')?.classList.remove('hidden');

	entries.forEach((entry, index) => {
		const item = document.createElement('div');
		item.className = 'leaderboard-entry';
		if (index < 3) {
			item.classList.add('leaderboard-entry--top');
		}

		const medal = ['🥇', '🥈', '🥉'][index] ?? String(index + 1);

		item.innerHTML = `
			<span class="leaderboard-rank">${medal}</span>
			<span class="leaderboard-name">${escapeHtml(entry.name)}</span>
			<span class="leaderboard-score">${entry.score} Punkte</span>
			<span class="leaderboard-badge leaderboard-badge--${entry.type}">${typeLabel(entry.type)}</span>
			<span class="leaderboard-date">${entry.date ? formatDate(entry.date) : '–'}</span>
		`;

		container.appendChild(item);
	});

	// Aktiven Filter-Button markieren
	document.querySelectorAll('.filter-button').forEach((button) => {
		const btnParams = new URLSearchParams(button.search);
		const btnType = btnParams.get('type');
		const isActive = filterType === null ? btnType === null : filterType === btnType;
		if (isActive) {
			button.setAttribute('aria-current', 'page');
		} else {
			button.removeAttribute('aria-current');
		}
	});
};

document.addEventListener('DOMContentLoaded', renderLeaderboard);
