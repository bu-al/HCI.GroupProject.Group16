const ROUND_COUNT = 5;
const QUESTION_SECONDS = 10;
const params = new URLSearchParams(window.location.search);
const mode = params.get('mode') === 'competitive' ? 'competitive' : 'casual';
const type = params.get('type') === 'artist' ? 'artist' : 'year';
const quizArtworks = [...artworks].sort(() => Math.random() - 0.5).slice(0, ROUND_COUNT);

let currentRound = 0;
let totalScore = 0;
let secondsLeft = QUESTION_SECONDS;
let timerInterval;
let answered = false;
let scoreSaved = false;

const modeLabel = document.getElementById('mode-label');
const questionTitle = document.getElementById('question-title');
const roundCount = document.getElementById('round-count');
const progress = document.querySelector('.progress-track');
const progressFill = document.getElementById('progress-fill');
const placeholder = document.getElementById('artwork-placeholder');
const timer = document.getElementById('timer');
const answerPanel = document.getElementById('answer-panel');
const yearControls = document.getElementById('year-controls');
const yearSlider = document.getElementById('year-slider');
const yearOutput = document.getElementById('year-output');
const artistChoices = document.getElementById('artist-choices');
const resultPanel = document.getElementById('round-result');
const finalPanel = document.getElementById('final-result');

modeLabel.textContent = mode === 'competitive' ? 'Wettkampf - Singleplayer' : 'Casual - Singleplayer';
questionTitle.textContent = type === 'artist' ? 'Wer hat dieses Werk geschaffen?' : 'Welches Jahr schätzt du?';
timer.hidden = mode !== 'competitive';
yearControls.hidden = type !== 'year';
artistChoices.hidden = type !== 'artist';

const stopTimer = () => {
	window.clearInterval(timerInterval);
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

const createArtistChoices = (correctArtist) => {
	const otherArtists = artworks
		.map((artwork) => artwork.artist)
		.filter((artist) => artist !== correctArtist)
		.sort(() => Math.random() - 0.5)
		.slice(0, 3);
	return [correctArtist, ...otherArtists].sort(() => Math.random() - 0.5);
};

const showQuestion = ()=>  {
	answered = false;
	const artwork = quizArtworks[currentRound];
	roundCount.textContent = `Runde ${currentRound + 1} von ${ROUND_COUNT}`;
	progress.setAttribute('aria-valuenow', currentRound);
	progressFill.style.width = `${(currentRound / ROUND_COUNT) * 100}%`;
	placeholder.setAttribute('aria-label', `Platzhalter für das Werk aus Runde ${currentRound + 1}`);
	resultPanel.hidden = true;
	answerPanel.hidden = false;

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
}

const submitAnswer = (answer) => {
	if (answered) return;
	answered = true;
	stopTimer();

	const artwork = quizArtworks[currentRound];
	let basePoints = 0;
	let response;
	if (answer === null) {
		response = 'Zeit abgelaufen – für diese Runde gibt es keine Punkte.';
	} else if (type === 'year') {
		const estimate = Number(answer);
		const difference = Math.abs(artwork.year - estimate);
		basePoints = Math.max(0, 100 - difference * 2);
		response = `Deine Schätzung: ${estimate}. Richtig war ${artwork.year}.`;
	} else {
		const isCorrect = answer === artwork.artist;
		basePoints = isCorrect ? 100 : 0;
		response = isCorrect ? 'Richtig erkannt!' : `Gesucht war ${artwork.artist}.`;
	}

	const timeBonus = mode === 'competitive' && answer !== null ? secondsLeft : 0;
	const earnedPoints = basePoints + timeBonus;
	totalScore += earnedPoints;

	document.getElementById('result-title').textContent = artwork.title;
	document.getElementById('result-detail').textContent = `${response} · ${artwork.artist}, ${artwork.year}`;
	document.getElementById('round-points').textContent = `+${earnedPoints} Punkte${timeBonus ? ` (inkl. ${timeBonus} Zeitbonus)` : ''}`;
	document.getElementById('next-round').textContent = currentRound === ROUND_COUNT - 1 ? 'Ergebnis ansehen →' : 'Nächste Runde →';
	answerPanel.hidden = true;
	resultPanel.hidden = false;
	progress.setAttribute('aria-valuenow', currentRound + 1);
	progressFill.style.width = `${((currentRound + 1) / ROUND_COUNT) * 100}%`;
}

document.getElementById('next-round').addEventListener('click', () => {
	currentRound += 1;
	if (currentRound >= quizArtworks.length) {
		stopTimer();
		resultPanel.hidden = true;
		finalPanel.hidden = false;
		document.getElementById('final-score').textContent = `${totalScore} Punkte`;
		document.querySelector('.quiz-heading').hidden = true;
		progress.hidden = true;
		placeholder.closest('.artwork-panel').hidden = true;
		return;
	}
	showQuestion();
});

yearSlider.addEventListener('input', () => {
	yearOutput.value = yearSlider.value;
	yearOutput.textContent = yearSlider.value;
});
document.getElementById('submit-year').addEventListener('click', () => submitAnswer(Number(yearSlider.value)));

document.getElementById('save-score-form').addEventListener('submit', (event) => {
	event.preventDefault();
	if (scoreSaved) return;
	// Update player statistics
	setTotalAbsolvedGames();
	setTotalAmountOfPoints(totalScore);
	setAverageAmountOfPoints();
	scoreSaved = true;
	document.getElementById('save-message').textContent = 'Ergebnis gespeichert!';
	document.getElementById('save-message').hidden = false;
	document.querySelector('#save-score-form button').disabled = true;
});

showQuestion();
