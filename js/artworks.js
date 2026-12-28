// API: Metropolitan Museum of Art (sendet CORS-Header, funktioniert direkt im Browser)
const BASE_URL = "https://collectionapi.metmuseum.org/public/collection/v1";

const parseYear = (dateString) => {
    if (!dateString) return null;
    const match = String(dateString).match(/\b\d{4}\b/);
    return match ? parseInt(match[0], 10) : null;
};

const mapArtwork = (item) => ({
    id: item.objectID,
    title: item.title ?? "Unbekannter Titel",
    artist: item.artistDisplayName ?? "Unbekannt",
    year: parseYear(item.objectDate),
    image: item.primaryImage || "https://via.placeholder.com/300x300?text=Kein+Bild",
});

const getArtworkById = async (id) => {
    const response = await fetch(`${BASE_URL}/objects/${id}`);

    if (!response.ok) {
        console.warn(`Objekt ${id} konnte nicht geladen werden: ${response.status}`);
        return null;
    }

    return await response.json();
};



const getRandomPaintings = async (count = 5) => {
    const safeCount = Math.min(Math.max(count, 1), 20);

    const searchUrl =
        `${BASE_URL.replace('/v1', '/v1.1')}/search` +
        `?medium=Paintings&hasImages=true&limit=100`;

    const response = await fetch(searchUrl);

    if (!response.ok) {
        throw new Error(`Met-Suche fehlgeschlagen: ${response.status}`);
    }

    const { objectIDs = [], total = 0 } = await response.json();

    if (objectIDs.length === 0) {
        throw new Error("Keine Gemälde gefunden.");
    }

    const shuffled = [...objectIDs]
        .sort(() => Math.random() - 0.5);

    const artworks = [];

    for (const id of shuffled.slice(0, 30)) {
        if (artworks.length >= safeCount) break;

        try {
            const item = await getArtworkById(id);

            if (item && item.primaryImage) {
                artworks.push(mapArtwork(item));
            }
        } catch (error) {
            console.warn(`Objekt ${id} übersprungen:`, error);
        }
    }

    if (artworks.length < safeCount) {
        throw new Error(
            `Nur ${artworks.length} von ${safeCount} Gemälden geladen.`
        );
    }

    return artworks;
};


