const ROUND_COUNT = 5;
const QUESTION_SECONDS = 10;
const params = new URLSearchParams(window.location.search);
const mode = params.get('mode') === 'competitive' ? 'competitive' : 'casual';
const type = params.get('type') === 'artist' ? 'artist' : 'year';
const players = mode === 'competitive' ? 1 : (Number(params.get('players')) === 2 ? 2 : 1);

let quizArtworks = [];
let artistDistractorPool = [];

let currentRound = 0;
let currentPlayer = 1;
let scores = { 1: 0, 2: 0 };
let secondsLeft = QUESTION_SECONDS;
let timerInterval;
let answered = false;
let scoreSaved = false;

const totalRounds = players * ROUND_COUNT;

const loader = document.getElementById('quiz-loader');
const apiStatus = document.getElementById('api-status');
const modeLabel = document.getElementById('mode-label');
const questionTitle = document.getElementById('question-title');
const turnIndicator = document.getElementById('turn-indicator');
const questionKind = document.getElementById('question-kind');
const answerHeading = document.getElementById('answer-heading');
const roundCount = document.getElementById('round-count');
const artworkImage = document.getElementById('artwork-image');
const flipCard = document.querySelector('#artwork-frame .flip-card');
const backArtworkTitle = document.getElementById('back-artwork-title');
const backArtist = document.getElementById('back-artist');
const backYear = document.getElementById('back-year');
const progress = document.querySelector('.progress-track');
const progressFill = document.getElementById('progress-fill');
const timer = document.getElementById('timer');
const answerPanel = document.getElementById('answer-panel');
const yearControls = document.getElementById('year-controls');
const yearSlider = document.getElementById('year-slider');
const yearOutput = document.getElementById('year-output');
const artistChoices = document.getElementById('artist-choices');
const resultPanel = document.getElementById('round-result');
const finalPanel = document.getElementById('final-result');
const finalCarouselCount = document.getElementById('final-carousel-count');

let finalArtworkIndex = 0;

const setApiStatus = (message) => {
	apiStatus.textContent = message;
	apiStatus.hidden = !message;
};

modeLabel.textContent = mode === 'competitive' ? 'Wettkampf' : 'Casual';
questionTitle.textContent = type === 'artist' ? 'Wer hat dieses Werk geschaffen?' : 'Welches Jahr schätzt du?';
questionKind.textContent = type === 'artist' ? 'Künstler' : 'Jahreszahl';
answerHeading.textContent = type === 'artist'
	? 'Wer hat dieses Werk geschaffen?'
	: 'Wann wurde dieses Werk geschaffen?';
timer.hidden = mode !== 'competitive';
yearControls.hidden = type !== 'year';
artistChoices.hidden = type !== 'artist';

const updateTurnIndicator = () => {
	if (!turnIndicator) return;
	turnIndicator.textContent = `Spieler ${currentPlayer}`;
	turnIndicator.dataset.player = currentPlayer;
};

if (turnIndicator) {
	turnIndicator.hidden = players < 2;
	updateTurnIndicator();
}

const stopTimer = () => {
	window.clearInterval(timerInterval);
};

const showFinalArtwork = () => {
	const artwork = quizArtworks[finalArtworkIndex];
	artworkImage.src = artwork.image;
	artworkImage.alt = artwork.title;
	finalCarouselCount.textContent = `${finalArtworkIndex + 1} von ${quizArtworks.length}`;
};

const startFinalCarousel = () => {
	finalArtworkIndex = 0;
	showFinalArtwork();
	finalCarouselCount.hidden = false;
	if (quizArtworks.length < 2) return;

	window.setInterval(() => {
		finalArtworkIndex = (finalArtworkIndex + 1) % quizArtworks.length;
		showFinalArtwork();
	}, 2500);
};

const startTimer = () => {
	stopTimer();
	if (mode !== 'competitive') return;

	secondsLeft = QUESTION_SECONDS;
	timer.textContent = secondsLeft;
	timer.classList.remove('timer-low');
	timerInterval = window.setInterval(() => {
		secondsLeft -= 1;
		timer.textContent = secondsLeft;
		timer.classList.toggle('timer-low', secondsLeft <= 5);
		if (secondsLeft <= 0) submitAnswer(null);
	}, 1000);
};

const shuffleArtists = (artists) => {
	const shuffled = [...artists];
	for (let index = shuffled.length - 1; index > 0; index -= 1) {
		const randomIndex = Math.floor(Math.random() * (index + 1));
		[shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
	}
	return shuffled;
};

const createArtistChoices = (correctArtist) => {
	const correctKey = correctArtist.trim().toLowerCase();
	const selectedKeys = new Set([correctKey]);
	const wrongArtists = [];

	const addWrongArtists = (candidates) => {
		for (const artist of shuffleArtists(candidates)) {
			const normalizedArtist = artist.trim().toLowerCase();
			if (selectedKeys.has(normalizedArtist)) continue;
			selectedKeys.add(normalizedArtist);
			wrongArtists.push(artist);
			if (wrongArtists.length === 3) return;
		}
	};

	addWrongArtists(artistDistractorPool);
	if (wrongArtists.length < 3) {
		addWrongArtists(quizArtworks.map((artwork) => artwork.artist));
	}

	return shuffleArtists([correctArtist, ...wrongArtists]);
};

const showQuestion = ()=>  {
	answered = false;
	const artwork = quizArtworks[currentRound];
	artworkImage.src = artwork.image;
	backArtworkTitle.textContent = artwork.title;
	backArtist.textContent = artwork.artist;
	backYear.textContent = artwork.year ?? 'Jahr unbekannt';
	roundCount.textContent = `Runde ${currentRound + 1} von ${totalRounds}`;
	progress.setAttribute('aria-valuenow', currentRound);
	progressFill.style.width = `${(currentRound / totalRounds) * 100}%`;
	resultPanel.hidden = true;
	answerPanel.hidden = false;

	if (players === 2) {
		updateTurnIndicator();
	}

	if (type === 'year') {
		yearSlider.value = '1700';
		yearOutput.value = yearSlider.value;
		yearOutput.textContent = yearSlider.value;
	} else {
		artistChoices.replaceChildren();
		createArtistChoices(artwork.artist).forEach((artist) => {
			const button = document.createElement('button');
			button.className = 'button button-choice';
			button.type = 'button';
			button.textContent = artist;
			button.addEventListener('click', () => submitAnswer(artist));
			artistChoices.appendChild(button);
		});
	}
	startTimer();
};

const submitAnswer = (answer) => {
	if (answered) return;
	answered = true;
	stopTimer();

	const artwork = quizArtworks[currentRound];
	let basePoints = 0;
	let isCorrectArtist = false;
	let response;
	if (answer === null) {
		response = 'Zeit abgelaufen – für diese Runde gibt es keine Punkte.';
	} else if (type === 'year') {
		const estimate = Number(answer);
		const difference = Math.abs(artwork.year - estimate);
		basePoints = Math.max(0, 100 - difference * 2);
		response = `Deine Schätzung: ${estimate}. Richtig war ${artwork.year}.`;
	} else {
		isCorrectArtist = answer === artwork.artist;
		basePoints = isCorrectArtist ? 100 : 0;
		response = isCorrectArtist ? 'Richtig erkannt!' : `Gesucht war ${artwork.artist}.`;
	}

	flipCard.classList.add('flipped');
	const timeBonus = mode === 'competitive' && answer !== null
		&& (type !== 'artist' || isCorrectArtist)
		? secondsLeft
		: 0;
	const earnedPoints = basePoints + timeBonus;
	scores[currentPlayer] += earnedPoints;

	document.getElementById('result-title').textContent = artwork.title;
	document.getElementById('result-detail').textContent = `${response} · ${artwork.artist}, ${artwork.year}`;
	const playerAttribution = players === 2 ? ` für Spieler ${currentPlayer}` : '';
	document.getElementById('round-points').textContent = `+${earnedPoints} Punkte${playerAttribution}${timeBonus ? ` (inkl. ${timeBonus} Zeitbonus)` : ''}`;
	answerPanel.hidden = true;
	resultPanel.hidden = false;
	progress.setAttribute('aria-valuenow', currentRound + 1);
	progressFill.style.width = `${((currentRound + 1) / totalRounds) * 100}%`;
};

document.getElementById('next-round').addEventListener('click', () => {
	flipCard.classList.remove('flipped');
	currentRound += 1;
	if (players === 2) {
		currentPlayer = currentPlayer === 1 ? 2 : 1;
	}
	if (currentRound >= quizArtworks.length) {
		stopTimer();
		resultPanel.hidden = true;
		finalPanel.hidden = false;
		document.querySelector('.quiz-heading').hidden = true;
		document.querySelector('.artwork-panel').setAttribute('aria-label', 'Bilder der Quizrunde');
		timer.hidden = true;
		progress.hidden = true;

		const finalScoreEl = document.getElementById('final-score');
		if (players === 2) {
			const s1 = scores[1];
			const s2 = scores[2];
			let winnerText = '';
			if (s1 > s2) {
				winnerText = 'Spieler 1 gewinnt!';
			} else if (s2 > s1) {
				winnerText = 'Spieler 2 gewinnt!';
			} else {
				winnerText = `Unentschieden! Beide haben ${s1} Punkte.`;
			}
			finalScoreEl.textContent = winnerText;
			finalScoreEl.classList.add('final-score--multiplayer');
			const breakdown = document.createElement('p');
			breakdown.className = 'final-breakdown';
			breakdown.textContent = `Spieler 1: ${s1} Punkte · Spieler 2: ${s2} Punkte`;
			finalScoreEl.insertAdjacentElement('afterend', breakdown);
		} else {
			finalScoreEl.textContent = `${scores[1]} Punkte`;
			const form = document.getElementById('save-score-form');
			if (form) {
				setTotalAbsolvedGames();
				const finalScore = scores[1];
				setTotalAmountOfPoints(finalScore);
				setAverageAmountOfPoints();
			}
		}
		startFinalCarousel();
		return;
	}
	showQuestion();
});

yearSlider.addEventListener('input', () => {
	yearOutput.value = yearSlider.value;
	yearOutput.textContent = yearSlider.value;
});
document.getElementById('submit-year').addEventListener('click', () => submitAnswer(Number(yearSlider.value)));


document.addEventListener('DOMContentLoaded', () => {
	const form = document.getElementById('save-score-form');
	if (form) {
		form.classList.toggle('hidden', mode !== 'competitive');
	}
});

document.getElementById('save-score-form').addEventListener('submit', (event) => {
	event.preventDefault();
	if (scoreSaved) return;
	scoreSaved = true;

	const nameInput = document.getElementById('player-name');
	const name = nameInput ? (nameInput.value.trim() || 'Du') : 'Du';

	const finalScore = players === 2 ? Math.max(scores[1], scores[2]) : scores[1];
	saveLeaderboardEntry({
		name,
		score: finalScore,
		type,
		date: new Date().toISOString()
	});

	document.getElementById('save-message').textContent = 'Ergebnis gespeichert!';
	document.getElementById('save-message').hidden = false;
	document.querySelector('#save-score-form button').disabled = true;
});

const init = async () => {
	try {
		quizArtworks = await getRandomPaintings(totalRounds);
		if (type === 'artist') {
			artistDistractorPool = await getCachedArtistNames(
				quizArtworks.map((artwork) => artwork.artist)
			);
		}
		showQuestion();
	} catch (error) {
		console.error('Fehler beim Laden der Kunstwerke:', error);
		setApiStatus(error instanceof Error ? error.message : String(error));
		questionTitle.textContent = 'Fehler beim Laden der Kunstwerke.';
		answerPanel.hidden = true;
	} finally {
		loader.hidden = true;
	}
};

init();