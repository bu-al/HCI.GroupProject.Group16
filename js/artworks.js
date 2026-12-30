// Metropolitan Museum of Art Collection API
const BASE_URL = "https://collectionapi.metmuseum.org/public/collection/v1";
const BATCH_SIZE = 25;
const PARALLEL_SIZE = 5;
const MAX_RATE_LIMIT_RETRIES = 5;
const MAX_FORBIDDEN_RETRIES = 1;
const FORBIDDEN_RETRY_DELAY_MS = 60000;
const FORBIDDEN_REFILL_DELAY_MS = 300000;
const MAX_NETWORK_RETRIES = 2;
const NETWORK_RETRY_BASE_MS = 1000;
const MAX_ARTWORK_WAIT_MS = 60000;
const MAX_ARTWORK_WAIT_SECONDS = MAX_ARTWORK_WAIT_MS / 1000;
const MAX_ARTIST_POOL_WAIT_MS = 10000;
const REFILL_RETRY_DELAY_MS = 5000;
const CACHE_HIGH_WATER_MARK = 100;
const CACHE_LOW_WATER_MARK = 50;
const INTER_BATCH_DELAY_MS = 2000;
const MAX_SEARCH_WINDOW = 10000;
const START_YEAR = 1400;
const END_YEAR = 2000;
const MEDIA_TYPES = ["Paintings", "Sculpture"];

let rateLimitRetryAt = 0;
let backgroundRefillPromise;

class RateLimitError extends Error {
    constructor() {
        super("Die Kunst-API ist weiterhin im Rate-Limit.");
        this.name = "RateLimitError";
    }
}

class ArtworkForbiddenError extends Error {
    constructor() {
        super("Die Kunst-API verweigert nach mehreren Versuchen weiterhin den Zugriff (403).");
        this.name = "ArtworkForbiddenError";
    }
}

class ArtworkHttpError extends Error {
    constructor(status) {
        super(`Die Kunst-API lieferte den HTTP-Status ${status}.`);
        this.name = "ArtworkHttpError";
    }
}

class ArtworkNetworkError extends Error {
    constructor(cause) {
        super("Die Kunst-API ist nicht erreichbar. Möglich sind ein Netzwerk-Fehler");
        this.name = "ArtworkNetworkError";
        this.cause = cause;
    }
}

const delay = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

const getRetryDelay = (response, attempt) => {
    const retryAfter = response.headers.get("Retry-After");
    const seconds = Number(retryAfter);
    if (retryAfter && Number.isFinite(seconds)) return Math.max(0, seconds * 1000);

    const retryDate = retryAfter ? Date.parse(retryAfter) : NaN;
    if (Number.isFinite(retryDate)) return Math.max(0, retryDate - Date.now());

    return Math.min(30000, 1000 * (2 ** attempt));
};

const waitForRateLimit = async () => {
    while (Date.now() < rateLimitRetryAt) {
        const remainingRateLimitWait = rateLimitRetryAt - Date.now();
        await delay(remainingRateLimitWait);
    }
};

const fetchWithRateLimitRetry = async (url) => {
    let rateLimitRetries = 0;
    let forbiddenRetries = 0;
    let networkRetries = 0;

    while (true) {
        await waitForRateLimit();
        let response;
        try {
            response = await fetch(url);
        } catch (error) {
            if (networkRetries >= MAX_NETWORK_RETRIES) throw new ArtworkNetworkError(error);
            const retryDelay = NETWORK_RETRY_BASE_MS * (2 ** networkRetries);
            await delay(retryDelay);
            networkRetries += 1;
            continue;
        }

        if (response.status === 403) {
            if (forbiddenRetries >= MAX_FORBIDDEN_RETRIES) throw new ArtworkForbiddenError();
            const retryDelay = Math.max(
                FORBIDDEN_RETRY_DELAY_MS,
                getRetryDelay(response, forbiddenRetries)
            );
            rateLimitRetryAt = Math.max(
                rateLimitRetryAt,
                Date.now() + retryDelay
            );
            forbiddenRetries += 1;
            await waitForRateLimit();
            await delay(Math.random() * 300);
            continue;
        }

        if (response.status !== 429) return response;
        if (rateLimitRetries >= MAX_RATE_LIMIT_RETRIES) throw new RateLimitError();

        rateLimitRetryAt = Math.max(
            rateLimitRetryAt,
            Date.now() + getRetryDelay(response, rateLimitRetries)
        );
        rateLimitRetries += 1;
        await waitForRateLimit();
        await delay(Math.random() * 300);
    }
};

const parseYear = (dateString, beginDate, endDate) => {
    const completedYear = Number(endDate);
    if (Number.isInteger(completedYear) && completedYear !== 0) return completedYear;

    const match = String(dateString ?? "").match(/\b\d{4}\b/);
    if (match) return parseInt(match[0], 10);

    const startedYear = Number(beginDate);
    if (Number.isInteger(startedYear) && startedYear !== 0) return startedYear;

    return null;
};

const mapArtwork = (item) => ({
    id: item.objectID,
    title: typeof item.title === "string" && item.title.trim()
        ? item.title.trim()
        : "Unbekannter Titel",
    artist: getArtistName(item),
    year: parseYear(item.objectDate, item.objectBeginDate, item.objectEndDate),
    image: item.primaryImage || item.primaryImageSmall || "https://via.placeholder.com/300x300?text=Kein+Bild",
});

const getArtworkById = async (id) => {
    const response = await fetchWithRateLimitRetry(
        `${BASE_URL}/objects/${id}`
    );

    if (!response.ok) {
        if (response.status === 404) return null;
        throw new ArtworkHttpError(response.status);
    }

    return await response.json();
};

const DATABASE_NAME = "quizeeum-artworks";
const DATABASE_VERSION = 1;
const ARTWORK_STORE = "artworks";
const CACHE_STATE_STORE = "cacheState";

let artworkDatabasePromise;

const openArtworkDatabase = () => {
    if (typeof indexedDB === "undefined") {
        return Promise.reject(new Error("IndexedDB ist in diesem Browser nicht verfügbar."));
    }

    if (!artworkDatabasePromise) {
        artworkDatabasePromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

            request.onupgradeneeded = () => {
                const database = request.result;
                if (!database.objectStoreNames.contains(ARTWORK_STORE)) {
                    database.createObjectStore(ARTWORK_STORE, { keyPath: "id" });
                }
                if (!database.objectStoreNames.contains(CACHE_STATE_STORE)) {
                    database.createObjectStore(CACHE_STATE_STORE, { keyPath: "key" });
                }
            };

            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error ?? new Error("IndexedDB konnte nicht geöffnet werden."));
            request.onblocked = () => reject(new Error("IndexedDB wird von einem anderen Tab blockiert."));
        });
    }

    return artworkDatabasePromise;
};

const hasUsableArtist = (artist) => {
    if (typeof artist !== "string") return false;
    const normalizedArtist = artist.trim().toLowerCase();
    return normalizedArtist !== "" && normalizedArtist !== "unbekannt";
};

const getArtistName = (item) => {
    const displayName = typeof item?.artistDisplayName === "string"
        ? item.artistDisplayName.trim()
        : "";
    if (hasUsableArtist(displayName)) return displayName;

    const constituentArtists = Array.isArray(item?.constituents)
        ? item.constituents
            .filter((constituent) => constituent?.role === "Artist" && typeof constituent.name === "string")
            .map((constituent) => constituent.name.trim())
            .filter(hasUsableArtist)
        : [];
    return constituentArtists.join(", ");
};

const isValidArtwork = (item, seenIds) => {
    if (!item || (!item.primaryImage && !item.primaryImageSmall)) return false;
    if (!Number.isInteger(Number(item.objectID)) || Number(item.objectID) <= 0) return false;
    if (!hasUsableArtist(getArtistName(item))) return false;
    if (parseYear(item.objectDate, item.objectBeginDate, item.objectEndDate) === null) return false;
    return !seenIds.has(item.objectID);
};

const shuffle = (items) => {
    const shuffled = [...items];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
    }
    return shuffled;
};

const getCachedArtworkCount = async (database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(ARTWORK_STORE, "readonly");
    const request = transaction.objectStore(ARTWORK_STORE).count();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Cache-Größe konnte nicht gelesen werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB-Lesevorgang wurde abgebrochen."));
});

const getCachedRetryPage = async (database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(CACHE_STATE_STORE, "readonly");
    const request = transaction.objectStore(CACHE_STATE_STORE).get("retryPage");
    request.onsuccess = () => resolve(request.result?.value);
    request.onerror = () => reject(request.error ?? new Error("Wiederholungs-Position konnte nicht gelesen werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB-Lesevorgang wurde abgebrochen."));
});

const setCachedRetryPage = async (database, page) => new Promise((resolve, reject) => {
    const transaction = database.transaction(CACHE_STATE_STORE, "readwrite");
    const store = transaction.objectStore(CACHE_STATE_STORE);
    if (page) {
        store.put({ key: "retryPage", value: page });
    } else {
        store.delete("retryPage");
    }
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error ?? new Error("Wiederholungs-Position konnte nicht gespeichert werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Speichern der Wiederholungs-Position wurde abgebrochen."));
});

const getCachedNextMedium = async (database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(CACHE_STATE_STORE, "readonly");
    const request = transaction.objectStore(CACHE_STATE_STORE).get("nextMedium");
    request.onsuccess = () => resolve(request.result?.value);
    request.onerror = () => reject(request.error ?? new Error("Medium-Auswahl konnte nicht gelesen werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB-Lesevorgang wurde abgebrochen."));
});

const setCachedNextMedium = async (database, medium) => new Promise((resolve, reject) => {
    const transaction = database.transaction(CACHE_STATE_STORE, "readwrite");
    transaction.objectStore(CACHE_STATE_STORE).put({ key: "nextMedium", value: medium });
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error ?? new Error("Medium-Auswahl konnte nicht gespeichert werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Speichern der Medium-Auswahl wurde abgebrochen."));
});

const hasReachedCacheHighWaterMark = async (database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(CACHE_STATE_STORE, "readonly");
    const request = transaction.objectStore(CACHE_STATE_STORE).get("highWaterReached");
    request.onsuccess = () => resolve(request.result?.value === true);
    request.onerror = () => reject(request.error ?? new Error("Cache-Status konnte nicht gelesen werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB-Lesevorgang wurde abgebrochen."));
});

const setCacheHighWaterMarkReached = async (database, reached) => new Promise((resolve, reject) => {
    const transaction = database.transaction(CACHE_STATE_STORE, "readwrite");
    const store = transaction.objectStore(CACHE_STATE_STORE);
    if (reached) {
        store.put({ key: "highWaterReached", value: true });
    } else {
        store.delete("highWaterReached");
    }
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error ?? new Error("Cache-Status konnte nicht gespeichert werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Speichern des Cache-Status wurde abgebrochen."));
});

const saveArtworkBatch = async (database, artworks) => new Promise((resolve, reject) => {
    const transaction = database.transaction(ARTWORK_STORE, "readwrite");
    const artworkStore = transaction.objectStore(ARTWORK_STORE);
    const keysRequest = artworkStore.getAllKeys();
    keysRequest.onsuccess = () => {
        const existingIds = new Set(keysRequest.result);
        let remainingSlots = Math.max(0, CACHE_HIGH_WATER_MARK - existingIds.size);
        for (const artwork of artworks) {
            if (existingIds.has(artwork.id)) continue;
            if (remainingSlots <= 0) break;
            artworkStore.put(artwork);
            existingIds.add(artwork.id);
            remainingSlots -= 1;
        }
    };
    keysRequest.onerror = () => reject(keysRequest.error ?? new Error("Cache-Größe konnte nicht gelesen werden."));
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error ?? new Error("Kunstwerke konnten nicht gespeichert werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Speichern des Kunstwerk-Caches wurde abgebrochen."));
});

const selectDistinctArtworks = (artworks, count) => {
    const selected = [];
    const artists = new Set();

    for (const artwork of shuffle(artworks)) {
        const artist = artwork.artist?.trim();
        if (artist && artist !== "Unbekannt" && artists.has(artist)) continue;
        if (artist && artist !== "Unbekannt") artists.add(artist);
        selected.push(artwork);
        if (selected.length === count) break;
    }

    return selected;
};

const takeArtworksFromCache = async (count) => {
    const database = await openArtworkDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction([ARTWORK_STORE, CACHE_STATE_STORE], "readwrite");
        const store = transaction.objectStore(ARTWORK_STORE);
        const request = store.getAll();
        let result;

        request.onsuccess = () => {
            const validArtworks = request.result.filter((artwork) => hasUsableArtist(artwork.artist));
            for (const artwork of request.result) {
                if (!hasUsableArtist(artwork.artist)) store.delete(artwork.id);
            }
            const available = selectDistinctArtworks(validArtworks, count);
            result = {
                availableCount: available.length,
                remainingCount: validArtworks.length
            };
            if (available.length !== count) return;

            for (const artwork of available) store.delete(artwork.id);
            result.artworks = available;
            result.remainingCount -= available.length;
            if (result.remainingCount < CACHE_LOW_WATER_MARK) {
                transaction.objectStore(CACHE_STATE_STORE).delete("highWaterReached");
            }
        };
        request.onerror = () => reject(request.error ?? new Error("Kunstwerk-Cache konnte nicht gelesen werden."));
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error ?? new Error("Kunstwerk-Cache konnte nicht gelesen werden."));
        transaction.onabort = () => reject(transaction.error ?? new Error("Cache-Entnahme wurde abgebrochen."));
    });
};

const refillArtworkCache = async () => {
    const database = await openArtworkDatabase();
    const searchBase = `${BASE_URL.replace("/v1", "/v1.1")}/search`;
    const retryPage = await getCachedRetryPage(database);
    const hasRetryPage = MEDIA_TYPES.includes(retryPage?.medium)
        && Number.isInteger(retryPage.offset)
        && retryPage.offset >= 0
        && retryPage.offset <= MAX_SEARCH_WINDOW - BATCH_SIZE;
    const medium = hasRetryPage ? retryPage.medium : await getCachedNextMedium(database);
    const selectedMedium = MEDIA_TYPES.includes(medium) ? medium : MEDIA_TYPES[0];
    const baseFilters = {
        hasImages: "true",
        dateBegin: String(START_YEAR),
        dateEnd: String(END_YEAR),
        medium: selectedMedium
    };
    const maxOffset = Math.max(0, MAX_SEARCH_WINDOW - BATCH_SIZE);
    let offset = hasRetryPage
        ? retryPage.offset
        : Math.floor(Math.random() * (maxOffset + 1));
    let objectIDs = hasRetryPage
        && Array.isArray(retryPage.pendingIds)
        && retryPage.pendingIds.length > 0
        ? retryPage.pendingIds
        : null;

    if (!objectIDs) {
        const params = new URLSearchParams({
            ...baseFilters,
            limit: String(BATCH_SIZE),
            offset: String(offset)
        });
        await setCachedRetryPage(database, {
            medium: selectedMedium,
            offset,
            pendingIds: null
        });

        const fetchSearchPage = async () => {
            const response = await fetchWithRateLimitRetry(`${searchBase}?${params}`);
            if (!response.ok) {
                throw new Error(`Met-Suche fehlgeschlagen: ${response.status}`);
            }
            const data = await response.json();
            return Array.isArray(data.objectIDs) ? data.objectIDs : [];
        };

        objectIDs = await fetchSearchPage();
        if (objectIDs.length === 0 && offset !== 0) {
            offset = 0;
            params.set("offset", "0");
            await setCachedRetryPage(database, {
                medium: selectedMedium,
                offset,
                pendingIds: null
            });
            objectIDs = await fetchSearchPage();
        }
        if (objectIDs.length === 0) {
            await setCachedRetryPage(database, undefined);
            const nextMedium = MEDIA_TYPES[
                (MEDIA_TYPES.indexOf(selectedMedium) + 1) % MEDIA_TYPES.length
            ];
            await setCachedNextMedium(database, nextMedium);
            throw new Error("Keine Gemälde oder Skulpturen in diesem Suchbereich gefunden.");
        }
        const nextMedium = MEDIA_TYPES[
            (MEDIA_TYPES.indexOf(selectedMedium) + 1) % MEDIA_TYPES.length
        ];
        await setCachedNextMedium(database, nextMedium);
        await setCachedRetryPage(database, {
            medium: selectedMedium,
            offset,
            pendingIds: objectIDs
        });
    }

    const pendingIds = objectIDs;
    let rateLimitFailures = false;
    let forbiddenFailures = false;
    let networkFailures = false;
    let objectFailure;
    let cacheIsFull = false;

    let index = 0;
    while (index < pendingIds.length) {
        const cachedCount = await getCachedArtworkCount(database);
        const availableSlots = Math.max(0, CACHE_HIGH_WATER_MARK - cachedCount);
        if (availableSlots === 0) {
            cacheIsFull = true;
            break;
        }

        const batch = pendingIds.slice(index, index + Math.min(PARALLEL_SIZE, availableSlots));
        index += batch.length;
        const results = await Promise.allSettled(
            batch.map((id) => getArtworkById(id))
        );
        let stopAfterBatch = false;
        const failedIds = [];
        const forbiddenIds = [];
        const artworks = [];
        const seenIds = new Set();

        for (const [batchIndex, result] of results.entries()) {
            const id = batch[batchIndex];
            if (result.status !== "fulfilled") {
                if (result.reason instanceof ArtworkForbiddenError) {
                    forbiddenIds.push(id);
                } else {
                    failedIds.push(id);
                }
                if (result.reason instanceof RateLimitError) {
                    rateLimitFailures = true;
                    stopAfterBatch = true;
                } else if (result.reason instanceof ArtworkNetworkError) {
                    networkFailures = true;
                    stopAfterBatch = true;
                } else if (!(result.reason instanceof ArtworkForbiddenError)) {
                    objectFailure = result.reason instanceof Error
                        ? result.reason
                        : new Error(String(result.reason));
                    stopAfterBatch = true;
                }
                continue;
            }

            const item = result.value;
            if (!isValidArtwork(item, seenIds)) continue;
            const mapped = mapArtwork(item);
            if (mapped.year == null) continue;
            seenIds.add(mapped.id ?? id);
            artworks.push(mapped);
        }

        if (forbiddenIds.length > 1) {
            failedIds.push(...forbiddenIds);
            forbiddenFailures = true;
            stopAfterBatch = true;
        } else if (forbiddenIds.length === 1) {
            console.warn(`Objekt ${forbiddenIds[0]} wurde nach 403-Wiederholungen übersprungen.`);
        }

        await saveArtworkBatch(database, artworks.splice(0));
        const remainingIds = [...pendingIds.slice(index), ...failedIds];
        await setCachedRetryPage(
            database,
            remainingIds.length > 0
                ? { medium: selectedMedium, offset, pendingIds: remainingIds }
                : undefined
        );
        if (stopAfterBatch) break;

        cacheIsFull = await getCachedArtworkCount(database) >= CACHE_HIGH_WATER_MARK;
        if (cacheIsFull) break;
        if (index < pendingIds.length) await delay(INTER_BATCH_DELAY_MS);
    }

    if (cacheIsFull) await setCacheHighWaterMarkReached(database, true);
    return { rateLimitFailures, forbiddenFailures, networkFailures, objectFailure };
};

let backgroundRefillError;

const startBackgroundRefill = () => {
    if (backgroundRefillPromise) return backgroundRefillPromise;

    backgroundRefillError = undefined;
    backgroundRefillPromise = (async () => {
        const database = await openArtworkDatabase();
        let cachedCount = await getCachedArtworkCount(database);
        const reachedHighWaterMark = await hasReachedCacheHighWaterMark(database);

        if (cachedCount >= CACHE_HIGH_WATER_MARK) {
            await setCacheHighWaterMarkReached(database, true);
            return;
        }
        if (reachedHighWaterMark && cachedCount >= CACHE_LOW_WATER_MARK) return;
        if (cachedCount < CACHE_LOW_WATER_MARK) {
            await setCacheHighWaterMarkReached(database, false);
        }

        while (true) {
            try {
                const result = await refillArtworkCache();
                if (result.rateLimitFailures) throw new RateLimitError();
                if (result.forbiddenFailures) throw new ArtworkForbiddenError();
                if (result.networkFailures) throw new ArtworkNetworkError();
                if (result.objectFailure) throw result.objectFailure;

                backgroundRefillError = undefined;
                cachedCount = await getCachedArtworkCount(database);
                if (cachedCount >= CACHE_HIGH_WATER_MARK) {
                    await setCacheHighWaterMarkReached(database, true);
                    return;
                }
            } catch (error) {
                backgroundRefillError = error;
                cachedCount = await getCachedArtworkCount(database);
                if (cachedCount >= CACHE_HIGH_WATER_MARK) {
                    await setCacheHighWaterMarkReached(database, true);
                    return;
                }
                await delay(
                    error instanceof ArtworkForbiddenError
                        ? FORBIDDEN_REFILL_DELAY_MS
                        : REFILL_RETRY_DELAY_MS
                );
            }
        }
    })()
        .catch((error) => {
            backgroundRefillError = error;
        })
        .finally(() => {
            backgroundRefillPromise = undefined;
        });

    return backgroundRefillPromise;
};

const getCachedArtistNames = async (excludedArtists = [], minimumCount = 3) => {
    const excluded = new Set(
        excludedArtists
            .filter((artist) => typeof artist === "string")
            .map((artist) => artist.trim().toLowerCase())
    );
    const deadline = Date.now() + MAX_ARTIST_POOL_WAIT_MS;

    while (true) {
        const database = await openArtworkDatabase();
        const artists = await new Promise((resolve, reject) => {
            const transaction = database.transaction(ARTWORK_STORE, "readonly");
            const request = transaction.objectStore(ARTWORK_STORE).getAll();
            request.onsuccess = () => {
                const uniqueArtists = new Map();
                for (const artwork of request.result) {
                    const artist = artwork.artist?.trim();
                    const normalizedArtist = artist?.toLowerCase();
                    if (!hasUsableArtist(artist) || excluded.has(normalizedArtist)) continue;
                    if (!uniqueArtists.has(normalizedArtist)) uniqueArtists.set(normalizedArtist, artist);
                }
                resolve([...uniqueArtists.values()]);
            };
            request.onerror = () => reject(request.error ?? new Error("Künstlerliste konnte nicht gelesen werden."));
            transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB-Lesevorgang wurde abgebrochen."));
        });

        if (artists.length >= minimumCount) return shuffle(artists);
        const cachedCount = await getCachedArtworkCount(database);
        const refillPaused = await hasReachedCacheHighWaterMark(database);
        if (
            Date.now() >= deadline ||
            cachedCount >= CACHE_HIGH_WATER_MARK ||
            (refillPaused && cachedCount >= CACHE_LOW_WATER_MARK)
        ) {
            return shuffle(artists);
        }

        startBackgroundRefill();
        await delay(Math.min(250, deadline - Date.now()));
    }
};

const getRandomPaintings = async (count = 5) => {
    const requestedCount = Math.max(1, Math.floor(Number(count) || 5));
    let cached = await takeArtworksFromCache(requestedCount);
    if (cached.artworks) {
        if (cached.remainingCount < CACHE_LOW_WATER_MARK) startBackgroundRefill();
        return cached.artworks;
    }

    startBackgroundRefill();
    const deadline = Date.now() + MAX_ARTWORK_WAIT_MS;

    while (Date.now() < deadline) {
        cached = await takeArtworksFromCache(requestedCount);
        if (cached.artworks) {
            if (cached.remainingCount < CACHE_LOW_WATER_MARK) startBackgroundRefill();
            return cached.artworks;
        }

        const remainingWait = deadline - Date.now();
        if (remainingWait <= 0) break;
        startBackgroundRefill();
        await delay(Math.min(250, remainingWait));
    }

    cached = await takeArtworksFromCache(requestedCount);
    if (cached.artworks) {
        if (cached.remainingCount < CACHE_LOW_WATER_MARK) startBackgroundRefill();
        return cached.artworks;
    }

    const error = new Error(
        `Nach bis zu ${MAX_ARTWORK_WAIT_SECONDS} Sekunden sind nur ${cached.availableCount} von ${requestedCount} benötigten Kunstwerken verfügbar.` +
        (backgroundRefillError ? ` Letzter API-Fehler: ${backgroundRefillError.message}` : "")
    );
    throw error;
};

if (document.body.hasAttribute("data-prefetch-artworks")) startBackgroundRefill();

