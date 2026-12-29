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

const renderLeaderboard = () => {
	const container = document.getElementById('leaderboard-list');
	const emptyEl = document.getElementById('leaderboard-empty');
	if (!container) return;

	const params = new URLSearchParams(window.location.search);
	const filterType = params.get('type');

	let entries = getLeaderboard();
	if (filterType) {
		entries = entries.filter((entry) => entry.type === filterType);
	}

	entries = entries.slice(0, MAX_ENTRIES);

	container.replaceChildren();

	if (entries.length === 0) {
		if (emptyEl) emptyEl.hidden = false;
		return;
	}

	if (emptyEl) emptyEl.hidden = true;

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
		`;

		container.appendChild(item);
	});
};

document.addEventListener('DOMContentLoaded', renderLeaderboard);
