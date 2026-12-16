const getCurrentLeaderboard = () => {
    try {
        const savedLeaderboard = localStorage.getItem('leaderboard');
        const records = JSON.parse(savedLeaderboard);
        return Array.isArray(savedLeaderboard) ? savedLeaderboard : [];
    } catch (error) {
        return [];
    }
};

const saveLeaderboardScore = (name, score, mode = 'casual', type = 'year') => {
    const leaderboard = getCurrentLeaderboard();
    leaderboard.push({
        name: name.trim() || 'Du',
        score: Number(score) || 0,
        mode,
        type,
        date: new Date().toISOString()
    });
    localStorage.setItem('leaderboard', JSON.stringify(leaderboard));
};

const getLeaderboard = () => {
    return getRecords().sort((first, second) => second.score - first.score);
};