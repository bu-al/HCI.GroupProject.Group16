// Metropolitan Museum of Art Collection API
const BASE_URL = "https://collectionapi.metmuseum.org/public/collection/v1";
const BATCH_SIZE = 75;
const PARALLEL_SIZE = 2;
const MAX_RATE_LIMIT_RETRIES = 5;
const MAX_NETWORK_RETRIES = 2;
const NETWORK_RETRY_BASE_MS = 1000;
const MAX_ARTWORK_WAIT_MS = 60000;
const MAX_ARTWORK_WAIT_SECONDS = MAX_ARTWORK_WAIT_MS / 1000;
const REFILL_RETRY_DELAY_MS = 5000;
const LOW_WATER_MARK = 10;
const MAX_SEARCH_WINDOW = 10000;
const START_YEAR = 1400;
const END_YEAR = 2000;

let rateLimitRetryAt = 0;
let backgroundRefillPromise;

class RateLimitError extends Error {
    constructor() {
        super("Die Kunst-API ist weiterhin im Rate-Limit.");
        this.name = "RateLimitError";
    }
}

class ArtworkNetworkError extends Error {
    constructor(cause) {
        super("Die Kunst-API ist nicht erreichbar. Möglich sind ein Netzwerk-Fehler");
        this.name = "ArtworkNetworkError";
        this.cause = cause;
    }
}

class ArtworkWaitTimeoutError extends Error {
    constructor() {
        super("Die Wartezeit auf die Kunst-API ist abgelaufen.");
        this.name = "ArtworkWaitTimeoutError";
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

const waitForRateLimit = async (deadline) => {
    while (Date.now() < rateLimitRetryAt) {
        const remainingRateLimitWait = rateLimitRetryAt - Date.now();
        const remainingDeadline = deadline === undefined
            ? remainingRateLimitWait
            : deadline - Date.now();
        if (remainingDeadline <= 0) throw new ArtworkWaitTimeoutError();
        await delay(Math.min(remainingRateLimitWait, remainingDeadline));
    }

    if (deadline !== undefined && Date.now() >= deadline) throw new ArtworkWaitTimeoutError();
};

const fetchBeforeDeadline = async (url, deadline) => {
    if (deadline === undefined) return await fetch(url);
    if (Date.now() >= deadline) throw new ArtworkWaitTimeoutError();

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), deadline - Date.now());
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (Date.now() >= deadline) throw new ArtworkWaitTimeoutError();
        return response;
    } catch (error) {
        if (Date.now() >= deadline) throw new ArtworkWaitTimeoutError();
        throw error;
    } finally {
        window.clearTimeout(timeoutId);
    }
};

const fetchWithRateLimitRetry = async (url, onRateLimit, onNetworkRetry, deadline) => {
    let rateLimitRetries = 0;
    let networkRetries = 0;

    while (true) {
        await waitForRateLimit(deadline);
        let response;
        try {
            response = await fetchBeforeDeadline(url, deadline);
        } catch (error) {
            if (error instanceof ArtworkWaitTimeoutError) throw error;
            if (networkRetries >= MAX_NETWORK_RETRIES) throw new ArtworkNetworkError(error);
            const retryDelay = NETWORK_RETRY_BASE_MS * (2 ** networkRetries);
            onNetworkRetry?.(networkRetries + 1, MAX_NETWORK_RETRIES, retryDelay);
            await delay(deadline === undefined ? retryDelay : Math.min(retryDelay, deadline - Date.now()));
            networkRetries += 1;
            continue;
        }

        if (response.status !== 429) return response;
        if (rateLimitRetries >= MAX_RATE_LIMIT_RETRIES) throw new RateLimitError();

        rateLimitRetryAt = Math.max(
            rateLimitRetryAt,
            Date.now() + getRetryDelay(response, rateLimitRetries)
        );
        onRateLimit?.();
        rateLimitRetries += 1;
        await waitForRateLimit(deadline);
        await delay(Math.random() * 300);
    }
};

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
    image: item.primaryImage || item.primaryImageSmall || "https://via.placeholder.com/300x300?text=Kein+Bild",
});

const getArtworkById = async (id, onRateLimit, onNetworkRetry, deadline) => {
    const response = await fetchWithRateLimitRetry(
        `${BASE_URL}/objects/${id}`,
        onRateLimit,
        onNetworkRetry,
        deadline
    );

    if (!response.ok) {
        console.warn(`Objekt ${id} konnte nicht geladen werden: ${response.status}`);
        return null;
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

const hasValidYear = (item) => {
    const begin = Number(item?.objectBeginDate);
    const end = Number(item?.objectEndDate);

    const hasNumericYear =
        (Number.isFinite(begin) && begin !== 0) ||
        (Number.isFinite(end) && end !== 0);

    const dateText =
        typeof item?.objectDate === "string"
            ? item.objectDate.trim()
            : "";

    const hasTextYear =
        dateText.length > 0 &&
        !/unknown|undated|n\.d\./i.test(dateText);

    return hasNumericYear || hasTextYear;
};

const isValidArtwork = (item, seenIds) => {
    if (!item || (!item.primaryImage && !item.primaryImageSmall)) return false;
    if (!hasValidYear(item)) return false;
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

const getCachedNextOffset = async (database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(CACHE_STATE_STORE, "readonly");
    const request = transaction.objectStore(CACHE_STATE_STORE).get("nextOffset");
    request.onsuccess = () => resolve(request.result?.value);
    request.onerror = () => reject(request.error ?? new Error("Cache-Position konnte nicht gelesen werden."));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB-Lesevorgang wurde abgebrochen."));
});

const saveArtworkBatch = async (database, artworks, nextOffset) => new Promise((resolve, reject) => {
    const transaction = database.transaction([ARTWORK_STORE, CACHE_STATE_STORE], "readwrite");
    const artworkStore = transaction.objectStore(ARTWORK_STORE);
    for (const artwork of artworks) artworkStore.put(artwork);
    transaction.objectStore(CACHE_STATE_STORE).put({ key: "nextOffset", value: nextOffset });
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
        const transaction = database.transaction(ARTWORK_STORE, "readwrite");
        const store = transaction.objectStore(ARTWORK_STORE);
        const request = store.getAll();
        let result;

        request.onsuccess = () => {
            const available = selectDistinctArtworks(request.result, count);
            result = {
                availableCount: available.length,
                remainingCount: request.result.length
            };
            if (available.length !== count) return;

            for (const artwork of available) store.delete(artwork.id);
            result.artworks = available;
            result.remainingCount -= available.length;
        };
        request.onerror = () => reject(request.error ?? new Error("Kunstwerk-Cache konnte nicht gelesen werden."));
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error ?? new Error("Kunstwerk-Cache konnte nicht gelesen werden."));
        transaction.onabort = () => reject(transaction.error ?? new Error("Cache-Entnahme wurde abgebrochen."));
    });
};

const refillArtworkCache = async (onRateLimit, onNetworkRetry, deadline) => {
    const database = await openArtworkDatabase();
    const searchBase = `${BASE_URL.replace("/v1", "/v1.1")}/search`;
    const baseFilters = {
        medium: "Paintings",
        hasImages: "true",
        dateBegin: String(START_YEAR),
        dateEnd: String(END_YEAR)
    };
    const totalParams = new URLSearchParams({ ...baseFilters, limit: "1" });
    const totalResponse = await fetchWithRateLimitRetry(
        `${searchBase}?${totalParams}`,
        onRateLimit,
        onNetworkRetry,
        deadline
    );

    if (!totalResponse.ok) {
        throw new Error(`Met-Suche fehlgeschlagen: ${totalResponse.status}`);
    }

    const totalData = await totalResponse.json();
    const totalPaintings = Number(totalData.total) || 0;
    if (totalPaintings === 0) throw new Error("Keine Gemälde gefunden.");

    const reachableAmount = Math.min(totalPaintings, MAX_SEARCH_WINDOW);
    const maxOffset = Math.max(0, reachableAmount - BATCH_SIZE);
    const savedOffset = Number(await getCachedNextOffset(database));
    const offset = Number.isInteger(savedOffset) && savedOffset >= 0 && savedOffset <= maxOffset
        ? savedOffset
        : Math.floor(Math.random() * (maxOffset + 1));

    const params = new URLSearchParams({
        ...baseFilters,
        limit: String(BATCH_SIZE),
        offset: String(offset)
    });
    const response = await fetchWithRateLimitRetry(
        `${searchBase}?${params}`,
        onRateLimit,
        onNetworkRetry,
        deadline
    );

    if (!response.ok) {
        throw new Error(`Met-Suche fehlgeschlagen: ${response.status}`);
    }

    const data = await response.json();
    const objectIDs = Array.isArray(data.objectIDs)
        ? data.objectIDs
        : [];
    if (objectIDs.length === 0) throw new Error("Keine Gemälde in diesem Suchbereich gefunden.");

    const artworks = [];
    const seenIds = new Set();
    const shuffledIds = shuffle(objectIDs);
    let rateLimitFailures = false;
    let networkFailures = false;

    for (let index = 0; index < shuffledIds.length; index += PARALLEL_SIZE) {
        const batch = shuffledIds.slice(index, index + PARALLEL_SIZE);
        const results = await Promise.allSettled(
            batch.map((id) => getArtworkById(id, onRateLimit, onNetworkRetry, deadline))
        );
        let stopAfterBatch = false;

        for (const [batchIndex, result] of results.entries()) {
            const id = batch[batchIndex];
            if (result.status !== "fulfilled") {
                if (result.reason instanceof RateLimitError) {
                    rateLimitFailures = true;
                    stopAfterBatch = true;
                } else if (result.reason instanceof ArtworkNetworkError) {
                    networkFailures = true;
                    stopAfterBatch = true;
                }
                console.warn(`Objekt ${id} konnte nicht geladen werden:`, result.reason);
                continue;
            }

            const item = result.value;
            if (!isValidArtwork(item, seenIds)) continue;
            const mapped = mapArtwork(item);
            if (!mapped || mapped.year == null) continue;
            seenIds.add(mapped.id ?? id);
            artworks.push(mapped);
        }

        if (stopAfterBatch) break;
    }

    const nextOffset = rateLimitFailures || networkFailures
        ? offset
        : offset + BATCH_SIZE > maxOffset
            ? 0
            : offset + BATCH_SIZE;
    await saveArtworkBatch(database, artworks, nextOffset);
    return { rateLimitFailures, networkFailures };
};

const startBackgroundRefill = () => {
    if (backgroundRefillPromise) return;

    backgroundRefillPromise = refillArtworkCache(
        undefined,
        undefined,
        Date.now() + MAX_ARTWORK_WAIT_MS
    )
        .then(({ rateLimitFailures, networkFailures }) => {
            if (rateLimitFailures || networkFailures) {
                console.warn("Der Kunstwerk-Cache konnte nicht vollständig nachgeladen werden.");
            }
        })
        .catch((error) => {
            console.warn("Kunstwerke konnten im Hintergrund nicht nachgeladen werden:", error);
        })
        .finally(() => {
            backgroundRefillPromise = undefined;
        });
};

const getRandomPaintings = async (count = 5, handlers = {}) => {
    const requestedCount = Math.max(1, Math.floor(Number(count) || 5));
    let cached = await takeArtworksFromCache(requestedCount);
    if (cached.artworks) {
        if (cached.remainingCount <= LOW_WATER_MARK) startBackgroundRefill();
        return cached.artworks;
    }

    handlers.onCacheRefill?.();
    const deadline = Date.now() + MAX_ARTWORK_WAIT_MS;
    let lastError;

    while (Date.now() < deadline) {
        try {
            const refillResult = await refillArtworkCache(
                handlers.onRateLimit,
                handlers.onNetworkRetry,
                deadline
            );
            lastError = refillResult.rateLimitFailures
                ? new RateLimitError()
                : refillResult.networkFailures
                    ? new ArtworkNetworkError()
                    : undefined;
        } catch (error) {
            if (error instanceof ArtworkWaitTimeoutError) break;
            if (!(error instanceof RateLimitError) && !(error instanceof ArtworkNetworkError)) {
                handlers.onStatus?.(error.message);
                throw error;
            }
            lastError = error;
        }

        cached = await takeArtworksFromCache(requestedCount);
        if (cached.artworks) {
            handlers.onStatus?.("");
            if (cached.remainingCount <= LOW_WATER_MARK) startBackgroundRefill();
            return cached.artworks;
        }

        const remainingWait = deadline - Date.now();
        if (remainingWait <= 0) break;

        handlers.onStatus?.(
            lastError
                ? `${lastError.message} Wir versuchen es bis zu ${MAX_ARTWORK_WAIT_SECONDS} Sekunden erneut…`
                : `Es sind ${cached.availableCount} von ${requestedCount} Werken da. Wir laden weitere…`
        );
        await delay(Math.min(REFILL_RETRY_DELAY_MS, remainingWait));
    }

    cached = await takeArtworksFromCache(requestedCount);
    if (cached.artworks) {
        handlers.onStatus?.("");
        if (cached.remainingCount <= LOW_WATER_MARK) startBackgroundRefill();
        return cached.artworks;
    }

    const error = new Error(
        `Nach bis zu ${MAX_ARTWORK_WAIT_SECONDS} Sekunden sind nur ${cached.availableCount} von ${requestedCount} benötigten Gemälden verfügbar.` +
        (lastError ? ` Letzter API-Fehler: ${lastError.message}` : "")
    );
    handlers.onStatus?.(error.message);
    throw error;
};

