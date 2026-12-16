/**
 * {
 *    {
 *        type: 'totalAmountOfPoints',
 *        totalPoints: 0
 *    },
 *    {
 *        type: 'totalAbsolvedGames',
 *        totalGames: 0
 *    },
 *    {
 *        type: 'totalAmountOfWins',
 *        totalWins: 0
 *    }
 *
 * }
 */


const renderRecords = () => {
    const records = getRecordsFromLocalStorage();

    // Passende Einträge aus dem Array heraussuchen
    const pointsRecord = records.find(r => r.type === 'totalAmountOfPoints');
    const gamesRecord = records.find(r => r.type === 'totalAbsolvedGames');
    const avgRecord = records.find(r => r.type === 'averageAmountOfPoints');

    // DOM-Elemente selektieren
    const totalScoreEl = document.getElementById('total-score');
    const totalRoundsEl = document.getElementById('total-rounds');
    const averageScoreEl = document.getElementById('average-score');

    // Werte extrahieren (mit Fallback auf 0)
    const totalPoints = pointsRecord ? pointsRecord.totalPoints : 0;
    const totalGames = gamesRecord ? gamesRecord.totalGames : 0;

    const averagePoints = avgRecord && avgRecord.averagePoints > 0
        ? avgRecord.averagePoints
        : (totalGames > 0 ? Number((totalPoints / totalGames).toFixed(2)) : 0);

    if (totalScoreEl) totalScoreEl.textContent = totalPoints;
    if (totalRoundsEl) totalRoundsEl.textContent = totalGames;
    if (averageScoreEl) averageScoreEl.textContent = averagePoints;
};

const resetRecords = () => {
    localStorage.removeItem('records');
    renderRecords(); // Anzeige direkt wieder auf 0 setzen
};

const setTotalAmountOfPoints = (points) => {
    const records = getRecordsFromLocalStorage();
    const pointsRecord = records.find(r => r.type === 'totalAmountOfPoints');

    if (pointsRecord) {
        pointsRecord.totalPoints += Number(points);
        localStorage.setItem('records', JSON.stringify(records));
    }
};

const setTotalAbsolvedGames = () => {
    const records = getRecordsFromLocalStorage();
    const gamesRecord = records.find(r => r.type === 'totalAbsolvedGames');

    if (gamesRecord) {
        gamesRecord.totalGames += 1;
        localStorage.setItem('records', JSON.stringify(records));
    }
};

const setAverageAmountOfPoints = () => {
    const records = getRecordsFromLocalStorage();
    const pointsRecord = records.find(r => r.type === 'totalAmountOfPoints');
    const gamesRecord = records.find(r => r.type === 'totalAbsolvedGames');
    let avgRecord = records.find(r => r.type === 'averageAmountOfPoints');

    // Prüfen, ob Punkte und Spiele vorhanden sind und nicht durch 0 geteilt wird
    if (pointsRecord && gamesRecord && gamesRecord.totalGames > 0) {
        const average = pointsRecord.totalPoints / gamesRecord.totalGames;

        if (!avgRecord) {
            avgRecord = { type: 'averageAmountOfPoints', averagePoints: 0 };
            records.push(avgRecord);
        }

        avgRecord.averagePoints = Number(average.toFixed(2)); // Auf 2 Nachkommastellen runden
        localStorage.setItem('records', JSON.stringify(records));
    }
};

const getRecordsFromLocalStorage = () => {
    const storedRecords = JSON.parse(localStorage.getItem('records') ?? '[]');
    if (!Array.isArray(storedRecords)) {
        throw new TypeError('Gespeicherte Spielerstatistik muss ein Array sein.');
    }

    const defaults = [
        { type: 'totalAmountOfPoints', totalPoints: 0 },
        { type: 'totalAbsolvedGames', totalGames: 0 },
        { type: 'totalAmountOfWins', totalWins: 0 },
        { type: 'averageAmountOfPoints', averagePoints: 0 }
    ];

    return defaults.map((record) =>
        storedRecords.find((storedRecord) => storedRecord.type === record.type) ?? record
    ).concat(storedRecords.filter(
        (storedRecord) => !defaults.some((record) => record.type === storedRecord.type)
    ));
};

document.addEventListener('DOMContentLoaded', () => {
    renderRecords();

    const resetButton = document.getElementById('reset-records');
    if (resetButton) {
        resetButton.addEventListener('click', resetRecords);
    }
});
