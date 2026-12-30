const params = new URLSearchParams(window.location.search);
const mode = params.get('mode') === 'competitive' ? 'competitive' : 'casual';

const linkYear = document.getElementById('link-year');
const linkArtist = document.getElementById('link-artist');
const playerSelect = document.getElementById('player-select');
const playerHeading = document.getElementById('player-heading');
const playerMenu = document.getElementById('player-menu');
const playerBtns = document.querySelectorAll('.player-btn');
let players = 1;

const updateLinks = () => {
    linkYear.href = `quiz.html?mode=${mode}&type=year&players=${players}`;
    linkArtist.href = `quiz.html?mode=${mode}&type=artist&players=${players}`;
};

if (mode === 'casual') {
    playerBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            playerBtns.forEach((b) => {
                const active = b === btn;
                b.classList.toggle('active', active);
                b.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
            players = Number(btn.dataset.players);
            updateLinks();
        });
    });
} else {
    playerHeading.hidden = true;
    playerMenu.hidden = true;
}

updateLinks();

const modeLabel = document.getElementById('mode-label');
modeLabel.textContent = mode === 'competitive' ? 'Wettkampf' : 'Casual';